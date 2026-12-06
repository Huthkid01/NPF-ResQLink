import { Prisma } from "@prisma/client";
import { estimatorForStrategy, hasPermission, rankDispatchCandidates } from "@resqlink/shared";
import { ACTIVE_INCIDENT_STATUSES, ASSIGNED_INCIDENT_STATUSES } from "@resqlink/shared";
import { AppError } from "../../lib/errors.js";
import type { AuthPrincipal, RequestMeta } from "../../lib/principal.js";
import { assertSameTenant } from "../../lib/tenant.js";
import { prisma } from "../../plugins/prisma.js";
import { realtime } from "../../realtime/hub.js";
import { publishIncidentUpdate } from "../incidents/events.js";
import { recordAudit } from "../audit/service.js";
import { assertCanDispatch, incidentReadWhere, officerOwns } from "../incidents/access.js";
import { getIncident, getIncidentForActor } from "../incidents/service.js";
import { listUnits } from "../units/service.js";
import { notifyUsers } from "../notifications/service.js";

const CLOSED = new Set(["resolved", "cancelled"]);

export async function dispatchSummary(auth: AuthPrincipal) {
  const where = incidentReadWhere(auth);
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [active, unacknowledged, assigned, resolvedLast24h, recentResolved, units] = await Promise.all([
    prisma.incident.count({ where: { AND: [where, { status: { in: [...ACTIVE_INCIDENT_STATUSES] } }] } }),
    prisma.incident.count({
      where: { AND: [where, { acknowledgedAt: null, status: { in: ["reported", "escalated"] } }] },
    }),
    prisma.incident.count({ where: { AND: [where, { status: { in: [...ASSIGNED_INCIDENT_STATUSES] } }] } }),
    prisma.incident.count({ where: { AND: [where, { status: "resolved", resolvedAt: { gte: since } }] } }),
    prisma.incident.findMany({
      where: { AND: [where, { status: "resolved" }] },
      orderBy: { resolvedAt: "desc" },
      take: 8,
      select: {
        id: true,
        reference: true,
        category: true,
        severity: true,
        resolvedAt: true,
        station: { select: { code: true, name: true } },
      },
    }),
    listUnits(auth),
  ]);
  return {
    data: {
      active,
      unacknowledged,
      assigned,
      unitsAvailable: units.filter((unit) => unit.status === "available").length,
      unitsOnDuty: units.filter((unit) => unit.status !== "offline" && unit.status !== "unavailable").length,
      resolvedLast24h,
      recentResolved: recentResolved.map((row) => ({
        ...row,
        resolvedAt: row.resolvedAt?.toISOString() ?? null,
      })),
    },
  };
}

export async function assignStation(
  auth: AuthPrincipal,
  incidentId: string,
  stationId: string,
  meta: RequestMeta,
) {
  if (!hasPermission(auth.role, "incidents:assign")) {
    throw new AppError("FORBIDDEN", "You cannot assign a station.", 403);
  }
  const incident = await getIncidentForActor(auth, incidentId);
  if (CLOSED.has(incident.status)) {
    throw new AppError("INVALID_TRANSITION", "A closed incident cannot be moved to another station.", 409);
  }
  const station = await prisma.policeStation.findFirst({
    where: { id: stationId, tenantId: incident.tenantId, deletedAt: null, status: "active" },
  });
  if (!station) throw new AppError("NOT_FOUND", "Station not found in this command.", 404);
  if (auth.role === "command_admin" && station.commandId !== auth.commandId) {
    throw new AppError("NOT_FOUND", "Station not found in this command area.", 404);
  }
  if ((auth.role === "dispatcher" || auth.role === "station_admin") && auth.stationId && station.id !== auth.stationId) {
    throw new AppError("FORBIDDEN", "You can only confirm your own station.", 403);
  }
  await prisma.incident.update({
    where: { id: incident.id },
    data: { stationId: station.id, commandId: station.commandId },
  });
  await recordAudit({
    tenantId: incident.tenantId,
    actorUserId: auth.userId,
    action: "incident.station_assigned",
    entityType: "incident",
    entityId: incident.id,
    metadata: { reference: incident.reference, stationId: station.id, stationCode: station.code },
    ...meta,
  });
  await publishIncidentUpdate("incident.updated", {
    ...incident,
    stationId: station.id,
    commandId: station.commandId,
  });
  return getIncident(auth, incident.id);
}

export async function addIncidentNote(
  auth: AuthPrincipal,
  incidentId: string,
  body: string,
  meta: RequestMeta,
) {
  if (!hasPermission(auth.role, "incidents:update_status")) {
    throw new AppError("FORBIDDEN", "You cannot add a dispatch note.", 403);
  }
  const incident = await getIncidentForActor(auth, incidentId);
  if (auth.role === "officer" && !officerOwns(auth, incident)) {
    throw new AppError("FORBIDDEN", "This incident is not assigned to you.", 403);
  }
  await prisma.incidentNote.create({
    data: {
      tenantId: incident.tenantId,
      incidentId: incident.id,
      authorUserId: auth.userId,
      body: body.trim(),
    },
  });
  await recordAudit({
    tenantId: incident.tenantId,
    actorUserId: auth.userId,
    action: "incident.note_added",
    entityType: "incident",
    entityId: incident.id,
    metadata: { reference: incident.reference },
    ...meta,
  });
  return getIncident(auth, incident.id);
}

export async function assignUnit(
  auth: AuthPrincipal,
  incidentId: string,
  unitId: string,
  meta: RequestMeta,
) {
  const incident = await getIncidentForActor(auth, incidentId);
  assertCanDispatch(auth, incident);
  assertSameTenant(auth, incident.tenantId);

  const unit = await loadDispatchUnit(incident.tenantId, unitId);
  assertDispatchChoice(incident, unit, "primary");

  const officer = await prisma.user.findFirst({
    where: { unitId: unit.id, status: "active", roleKey: "officer", deletedAt: null },
    select: { id: true, fullName: true },
  });
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.incident.update({
      where: { id: incident.id },
      data: {
        status: "dispatched",
        currentUnitId: unit.id,
        acknowledgedAt: incident.acknowledgedAt ?? now,
      },
    });
    await tx.incidentStatusHistory.create({
      data: {
        tenantId: incident.tenantId,
        incidentId: incident.id,
        fromStatus: incident.status,
        toStatus: "dispatched",
        actorUserId: auth.userId,
        note: `Assigned ${unit.callSign}.`,
      },
    });
    await tx.incidentAssignment.create({
      data: {
        tenantId: incident.tenantId,
        incidentId: incident.id,
        unitId: unit.id,
        officerUserId: officer?.id ?? null,
        assignedByUserId: auth.userId,
        status: "assigned",
      },
    });
    await lockAvailableUnit(tx, unit.id);
  });

  const notifyIds = officer ? [officer.id] : [];
  await notifyUsers({
    tenantId: incident.tenantId,
    userIds: notifyIds,
    incidentId: incident.id,
    type: "incident.assigned",
    title: `${unit.callSign} assigned`,
    body: `${incident.reference} has been assigned to ${unit.callSign}.`,
  });
  await recordAudit({
    tenantId: incident.tenantId,
    actorUserId: auth.userId,
    action: "incident.assigned",
    entityType: "incident",
    entityId: incident.id,
    metadata: { reference: incident.reference, callSign: unit.callSign, unitId: unit.id },
    ...meta,
  });
  await publishIncidentUpdate("incident.updated", {
    id: incident.id,
    tenantId: incident.tenantId,
    status: "dispatched",
    reference: incident.reference,
    stationId: incident.stationId,
    commandId: incident.commandId,
    currentUnitId: unit.id,
  });
  await realtime.publish(`station:${unit.stationId}`, { type: "unit.updated", data: { id: unit.id, tenantId: unit.tenantId, status: "dispatched" } });
  await realtime.publish(`unit:${unit.id}`, { type: "unit.updated", data: { id: unit.id, tenantId: unit.tenantId, status: "dispatched" } });

  return getIncidentForActor(auth, incident.id);
}

type DispatchUnit = Prisma.ResponseUnitGetPayload<{ include: { station: true } }>;

async function loadDispatchUnit(tenantId: string, unitId: string): Promise<DispatchUnit> {
  const unit = await prisma.responseUnit.findFirst({
    where: { id: unitId, tenantId, deletedAt: null },
    include: { station: true },
  });
  if (!unit || unit.station.deletedAt) throw new AppError("NOT_FOUND", "Response unit not found in this command.", 404);
  return unit;
}

function assertDispatchChoice(
  incident: { latitude: number; longitude: number; stationId: string | null; currentUnitId: string | null; routingStrategy?: string },
  unit: DispatchUnit,
  mode: "primary" | "backup",
) {
  const [ranking] = rankDispatchCandidates(
    [toCandidate(unit)],
    {
      latitude: incident.latitude,
      longitude: incident.longitude,
      stationId: incident.stationId,
      currentUnitId: incident.currentUnitId,
      mode,
    },
    estimatorForStrategy(unit.station.routingStrategy),
  );
  if (!ranking?.eligible) {
    throw new AppError("UNIT_INELIGIBLE", ranking?.reason ?? "That unit cannot take this incident.", 409);
  }
}

function toCandidate(unit: DispatchUnit) {
  return {
    id: unit.id,
    callSign: unit.callSign,
    status: unit.status,
    latitude: unit.latitude,
    longitude: unit.longitude,
    stationId: unit.stationId,
    stationStatus: unit.station.status,
    stationLatitude: unit.station.latitude,
    stationLongitude: unit.station.longitude,
    jurisdictionRadiusMeters: unit.station.jurisdictionRadiusMeters,
    simulated: unit.isSimulated || unit.station.isSimulated,
  };
}

async function lockAvailableUnit(tx: Prisma.TransactionClient, unitId: string) {
  const locked = await tx.responseUnit.updateMany({
    where: { id: unitId, status: "available", deletedAt: null },
    data: { status: "dispatched" },
  });
  if (locked.count !== 1) {
    throw new AppError("UNIT_UNAVAILABLE", "That unit was assigned to another incident.", 409);
  }
}

export async function recommendUnits(auth: AuthPrincipal, incidentId: string, mode: "primary" | "backup") {
  const incident = await getIncidentForActor(auth, incidentId);
  const units = await prisma.responseUnit.findMany({
    where: { tenantId: incident.tenantId, deletedAt: null },
    include: { station: true },
  });
  const strategy = units.find((unit) => unit.stationId === incident.stationId)?.station.routingStrategy ?? "gps_availability";
  const rankings = rankDispatchCandidates(
    units.filter((unit) => !unit.station.deletedAt).map(toCandidate),
    {
      latitude: incident.latitude,
      longitude: incident.longitude,
      stationId: incident.stationId,
      currentUnitId: incident.currentUnitId,
      mode,
    },
    estimatorForStrategy(strategy),
  );
  return {
    data: rankings.filter((row) => row.eligible).slice(0, 8),
    meta: { estimator: estimatorForStrategy(strategy).id, roadRouting: strategy === "road_when_configured" ? "not_configured" : "not_requested" },
  };
}

export async function reassignUnit(auth: AuthPrincipal, incidentId: string, unitId: string, meta: RequestMeta) {
  if (!hasPermission(auth.role, "incidents:assign")) throw new AppError("FORBIDDEN", "You cannot reassign a unit.", 403);
  const incident = await getIncidentForActor(auth, incidentId);
  if (incident.status === "resolved" || incident.status === "cancelled") {
    throw new AppError("INVALID_TRANSITION", "A closed incident cannot be reassigned.", 409);
  }
  const unit = await loadDispatchUnit(incident.tenantId, unitId);
  assertDispatchChoice(incident, unit, "primary");
  const previousUnitId = incident.currentUnitId;
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    if (previousUnitId) {
      await tx.responseUnit.updateMany({
        where: { id: previousUnitId, status: { in: ["dispatched", "en_route", "on_scene", "busy"] } },
        data: { status: "available" },
      });
      await tx.incidentAssignment.updateMany({
        where: { incidentId: incident.id, unitId: previousUnitId, status: { in: ["assigned", "accepted"] } },
        data: { status: "cancelled", completedAt: now },
      });
    }
    await lockAvailableUnit(tx, unit.id);
    await tx.incident.update({ where: { id: incident.id }, data: { currentUnitId: unit.id, status: "dispatched" } });
    await tx.incidentAssignment.create({
      data: {
        tenantId: incident.tenantId,
        incidentId: incident.id,
        unitId: unit.id,
        assignedByUserId: auth.userId,
        status: "assigned",
        note: "Reassigned",
      },
    });
  });
  await recordAudit({
    tenantId: incident.tenantId,
    actorUserId: auth.userId,
    action: "incident.reassigned",
    entityType: "incident",
    entityId: incident.id,
    metadata: { reference: incident.reference, unitId: unit.id, previousUnitId },
    ...meta,
  });
  await publishIncidentUpdate("incident.updated", {
    id: incident.id,
    tenantId: incident.tenantId,
    status: "dispatched",
    reference: incident.reference,
    stationId: incident.stationId,
    commandId: incident.commandId,
    currentUnitId: unit.id,
  });
  if (previousUnitId && previousUnitId !== unit.id) {
    await publishIncidentUpdate("incident.updated", {
      id: incident.id,
      tenantId: incident.tenantId,
      status: "dispatched",
      reference: incident.reference,
      stationId: incident.stationId,
      commandId: incident.commandId,
      currentUnitId: previousUnitId,
    });
  }
  return getIncident(auth, incident.id);
}

export async function requestBackupUnit(auth: AuthPrincipal, incidentId: string, unitId: string, meta: RequestMeta) {
  if (!hasPermission(auth.role, "incidents:assign")) throw new AppError("FORBIDDEN", "You cannot request a backup unit.", 403);
  const incident = await getIncidentForActor(auth, incidentId);
  if (!incident.currentUnitId) throw new AppError("INVALID_TRANSITION", "Assign a primary unit before requesting backup.", 409);
  const unit = await loadDispatchUnit(incident.tenantId, unitId);
  assertDispatchChoice(incident, unit, "backup");
  await prisma.$transaction(async (tx) => {
    await lockAvailableUnit(tx, unit.id);
    await tx.incidentAssignment.create({
      data: {
        tenantId: incident.tenantId,
        incidentId: incident.id,
        unitId: unit.id,
        assignedByUserId: auth.userId,
        status: "assigned",
        note: "Backup unit",
      },
    });
  });
  await recordAudit({
    tenantId: incident.tenantId,
    actorUserId: auth.userId,
    action: "incident.backup_requested",
    entityType: "incident",
    entityId: incident.id,
    metadata: { reference: incident.reference, unitId: unit.id },
    ...meta,
  });
  await publishIncidentUpdate("incident.updated", {
    id: incident.id,
    tenantId: incident.tenantId,
    status: incident.status,
    reference: incident.reference,
    stationId: incident.stationId,
    commandId: incident.commandId,
    currentUnitId: unit.id,
  });
  return getIncident(auth, incident.id);
}

export async function acknowledgeAssignment(auth: AuthPrincipal, incidentId: string, assignmentId: string, meta: RequestMeta) {
  const incident = await getIncidentForActor(auth, incidentId);
  const assignment = incident.assignments.find((row) => row.id === assignmentId);
  if (!assignment || assignment.status !== "assigned") {
    throw new AppError("NOT_FOUND", "That assignment is not waiting for acknowledgement.", 404);
  }
  const owns = assignment.officerUserId === auth.userId || (auth.unitId != null && assignment.unitId === auth.unitId);
  if (auth.role === "officer" && !owns) throw new AppError("FORBIDDEN", "This assignment is not yours.", 403);
  if (auth.role !== "officer" && !hasPermission(auth.role, "incidents:update_status")) {
    throw new AppError("FORBIDDEN", "You cannot acknowledge this assignment.", 403);
  }
  await prisma.incidentAssignment.update({
    where: { id: assignment.id },
    data: { status: "accepted", acceptedAt: new Date() },
  });
  await recordAudit({
    tenantId: incident.tenantId,
    actorUserId: auth.userId,
    action: "incident.assignment_acknowledged",
    entityType: "incident",
    entityId: incident.id,
    metadata: { assignmentId, reference: incident.reference },
    ...meta,
  });
  return getIncident(auth, incident.id);
}
