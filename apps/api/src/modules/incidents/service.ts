import { Prisma, type IncidentStatus as DbIncidentStatus } from "@prisma/client";
import {
  escalationNote,
  escalationTarget,
  hasPermission,
  cancellationAllowed,
  referencesMatch,
  resolveSeverity,
  titleForCategory,
  type IncidentCategory,
  type IncidentStatus,
} from "@resqlink/shared";
import { getConfig } from "../../config.js";
import { AppError } from "../../lib/errors.js";
import type { AuthPrincipal, RequestMeta } from "../../lib/principal.js";
import { hashToken, incidentReference, newToken } from "../../lib/tokens.js";
import { requireNigerianPhone } from "../../lib/phone.js";
import { toCsv } from "../../lib/csv.js";
import { prisma } from "../../plugins/prisma.js";
import { getRedis } from "../../plugins/redis.js";
import { getBullConnection } from "../../plugins/redis.js";
import { scheduleEscalation } from "../../jobs/escalation-queue.js";
import { recordAudit } from "../audit/service.js";
import { setGeography } from "../geolocation/nearest-station.js";
import { findNearestStation } from "../geolocation/nearest-station.js";
import { notifyUsers, staffRecipientIds } from "../notifications/service.js";
import { commandIntegrationStatus } from "../integrations/command.js";
import { assertCanReadIncident, assertStatusChange, incidentReadWhere, type IncidentRecord } from "./access.js";
import { publishIncidentUpdate } from "./events.js";
import { incidentDetailInclude, incidentListInclude, toIncidentDto } from "./presenter.js";

const ACTIVE_LOCATION_STATUSES = new Set<DbIncidentStatus>([
  "reported",
  "acknowledged",
  "dispatched",
  "en_route",
  "on_scene",
  "escalated",
]);

async function loadIncident(id: string): Promise<IncidentRecord> {
  const incident = await prisma.incident.findUnique({
    where: { id },
    include: incidentDetailInclude,
  });
  if (!incident) throw new AppError("NOT_FOUND", "Incident not found.", 404);
  return incident;
}

export async function getIncidentForActor(auth: AuthPrincipal, id: string): Promise<IncidentRecord> {
  const incident = await loadIncident(id);
  assertCanReadIncident(auth, incident);
  return incident;
}

export const INCIDENT_EXPORT_COLUMNS = [
  "reference",
  "createdAt",
  "status",
  "category",
  "severity",
  "station",
  "simulated",
] as const;

async function publishIncident(
  type: "incident.created" | "incident.updated",
  incident: {
    id: string;
    tenantId: string;
    status: string;
    reference: string;
    stationId?: string | null;
    commandId?: string | null;
    currentUnitId?: string | null;
  },
) {
  await publishIncidentUpdate(type, incident);
}

export async function createSos(input: {
  auth: AuthPrincipal | null;
  category: IncidentCategory;
  description?: string;
  phone: string;
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  addressText?: string;
  severity?: "critical" | "high" | "medium" | "low";
  discreet?: boolean;
  clientRequestId?: string;
  recordedAt?: string;
  meta: RequestMeta;
}) {
  const config = getConfig();
  if (!config.simulationMode) {
    throw new AppError(
      "INTEGRATION_NOT_CONFIGURED",
      "Live emergency reporting is disabled until an authorized police command integration is configured.",
      503,
    );
  }

  const phone = requireNigerianPhone(input.phone);
  const station = await findNearestStation(input.latitude, input.longitude);
  if (!station) {
    throw new AppError("NO_STATION_AVAILABLE", "No active station is available to receive this report.", 503);
  }
  if (!station.sosEnabled) {
    throw new AppError("SOS_DISABLED", "Emergency reporting is turned off for the nearest command.", 403);
  }

  if (input.clientRequestId) {
    const existing = await prisma.incident.findUnique({
      where: { clientRequestId: input.clientRequestId },
      include: incidentDetailInclude,
    });
    if (existing) return replaySos(existing, input.clientRequestId);
  }

  const trackingToken = newToken();
  const description = input.description?.trim() ? input.description.trim() : null;
  const addressText = input.addressText?.trim() ? input.addressText.trim() : null;
  const recordedAt = trustedTimestamp(input.recordedAt);
  const simulated = true;
  let createdId: string | null = null;

  for (let attempt = 0; attempt < 5 && !createdId; attempt += 1) {
    const reference = incidentReference();
    try {
      const created = await prisma.$transaction(async (tx) => {
        const incident = await tx.incident.create({
          data: {
            tenantId: station.tenantId,
            stationId: station.id,
            reporterUserId: input.auth?.userId ?? null,
            reference,
            trackingTokenHash: hashToken(trackingToken),
            category: input.category,
            severity: resolveSeverity(input.category, input.severity),
            status: "reported",
            title: titleForCategory(input.category),
            description,
            reporterPhone: phone,
            anonymous: input.auth == null,
            discreet: input.discreet === true,
            clientRequestId: input.clientRequestId ?? null,
            addressText,
            commandId: station.commandId,
            latitude: input.latitude,
            longitude: input.longitude,
            accuracyMeters: input.accuracyMeters ?? null,
            locationRecordedAt: recordedAt,
            lastLatitude: input.latitude,
            lastLongitude: input.longitude,
            lastAccuracyMeters: input.accuracyMeters ?? null,
            lastLocationAt: recordedAt,
            isSimulated: simulated,
          },
        });
        await tx.$executeRaw`
          UPDATE incidents
          SET geom = ST_SetSRID(ST_MakePoint(${input.longitude}, ${input.latitude}), 4326)::geography
          WHERE id = ${incident.id}::uuid
        `;
        await tx.incidentStatusHistory.create({
          data: {
            tenantId: station.tenantId,
            incidentId: incident.id,
            toStatus: "reported",
            actorUserId: input.auth?.userId ?? null,
            note: "Emergency report stored.",
          },
        });
        await tx.citizenLocationUpdate.create({
          data: {
            tenantId: station.tenantId,
            incidentId: incident.id,
            userId: input.auth?.userId ?? null,
            latitude: input.latitude,
            longitude: input.longitude,
            accuracyMeters: input.accuracyMeters ?? null,
            recordedAt,
          },
        });
        return incident;
      });
      createdId = created.id;
    } catch (error) {
      if (input.clientRequestId && isUniqueTarget(error, "client_request_id")) {
        const existing = await prisma.incident.findUnique({
          where: { clientRequestId: input.clientRequestId },
          include: incidentDetailInclude,
        });
        if (existing) return replaySos(existing, input.clientRequestId);
      }
      const duplicate = isUniqueTarget(error, "reference");
      if (!duplicate || attempt === 4) throw error;
    }
  }

  if (!createdId) {
    throw new AppError("REFERENCE_EXHAUSTED", "Could not allocate an incident reference. Try again.", 500);
  }

  const incident = await prisma.incident.findUniqueOrThrow({
    where: { id: createdId },
    include: incidentDetailInclude,
  });

  const recipients = await staffRecipientIds(station.tenantId, station.id);
  await notifyUsers({
    tenantId: station.tenantId,
    userIds: recipients,
    incidentId: incident.id,
    type: "incident.created",
    title: `New ${incident.title} report`,
    body: `${incident.reference} is waiting at ${station.name}. No SMS or email gateway is configured.`,
  });
  await recordAudit({
    tenantId: station.tenantId,
    actorUserId: input.auth?.userId ?? null,
    action: "incident.created",
    entityType: "incident",
    entityId: incident.id,
    metadata: {
      reference: incident.reference,
      category: incident.category,
      simulated: true,
      stationCode: station.code,
      distanceMeters: Math.round(station.distanceMeters),
    },
    ...input.meta,
  });
  await publishIncident("incident.created", incident);
  await scheduleEscalation(getBullConnection(), incident.id, station.escalationMinutes * 60 * 1000);
  if (input.clientRequestId) await rememberTrackingToken(input.clientRequestId, trackingToken);

  return {
    incident: toIncidentDto(incident, true),
    trackingToken,
    alreadyReceived: false,
    simulation: true,
    station: {
      id: station.id,
      name: station.name,
      code: station.code,
      command: station.tenantName,
    },
    distanceMeters: Math.round(station.distanceMeters),
    externalAlerts: { sms: "not_configured" as const, email: "not_configured" as const },
    commandIntegration: commandIntegrationStatus(true),
  };
}

export async function listIncidents(
  auth: AuthPrincipal,
  query: {
    limit: number;
    offset: number;
    tenantId?: string;
    status?: IncidentStatus;
    category?: IncidentCategory;
    severity?: "critical" | "high" | "medium" | "low";
    q?: string;
    sort?: string;
    order?: "asc" | "desc";
  },
) {
  const term = query.q?.trim();
  const direction = query.order === "asc" ? ("asc" as const) : ("desc" as const);
  const orderBy =
    query.sort === "status"
        ? { status: direction }
      : query.sort === "severity"
        ? { severity: direction }
        : query.sort === "category"
          ? { category: direction }
          : query.sort === "reference"
            ? { reference: direction }
            : { createdAt: direction };
  const where = {
    AND: [
      incidentReadWhere(auth, query.tenantId),
      query.status ? { status: query.status } : {},
      query.category ? { category: query.category } : {},
      query.severity ? { severity: query.severity } : {},
      term
        ? {
            OR: [
              { reference: { contains: term, mode: "insensitive" as const } },
              { title: { contains: term, mode: "insensitive" as const } },
              { description: { contains: term, mode: "insensitive" as const } },
            ],
          }
        : {},
    ],
  };
  const [total, rows] = await Promise.all([
    prisma.incident.count({ where }),
    prisma.incident.findMany({
      where,
      include: incidentListInclude,
      orderBy,
      take: query.limit,
      skip: query.offset,
    }),
  ]);
  const includePhone = auth.role === "citizen" || hasPermission(auth.role, "incidents:read");
  return {
    data: rows.map((row) => toIncidentDto(row, includePhone)),
    meta: {
      total,
      limit: query.limit,
      offset: query.offset,
      simulationMode: getConfig().simulationMode,
    },
  };
}

export async function getIncident(auth: AuthPrincipal, id: string) {
  const incident = await getIncidentForActor(auth, id);
  const includePhone = auth.role === "citizen" || hasPermission(auth.role, "incidents:read");
  return { data: toIncidentDto(incident, includePhone), meta: { simulationMode: getConfig().simulationMode } };
}

export async function trackByToken(token: string) {
  const incident = await prisma.incident.findUnique({
    where: { trackingTokenHash: hashToken(token) },
    include: incidentDetailInclude,
  });
  if (!incident) throw new AppError("NOT_FOUND", "That tracking code was not found.", 404);
  const simulation = getConfig().simulationMode || incident.isSimulated;
  return {
    data: toIncidentDto(incident, true),
    meta: {
      simulationMode: simulation,
      commandIntegration: commandIntegrationStatus(getConfig().simulationMode),
    },
  };
}

export async function changeIncidentStatus(
  auth: AuthPrincipal,
  incidentId: string,
  to: IncidentStatus,
  note: string | undefined,
  meta: RequestMeta,
) {
  const incident = await getIncidentForActor(auth, incidentId);
  assertStatusChange(auth, incident, to);
  const now = new Date();
  const cleanedNote = note?.trim() ? note.trim() : null;
  await prisma.$transaction(async (tx) => {
    await tx.incident.update({
      where: { id: incident.id },
      data: {
        status: to,
        ...(to === "acknowledged" && !incident.acknowledgedAt ? { acknowledgedAt: now } : {}),
        ...(to === "resolved" ? { resolvedAt: now } : {}),
      },
    });
    await tx.incidentStatusHistory.create({
      data: {
        tenantId: incident.tenantId,
        incidentId: incident.id,
        fromStatus: incident.status,
        toStatus: to,
        actorUserId: auth.userId,
        note: cleanedNote,
      },
    });
    await syncAssignments(tx, incident, to, now);
  });

  await recordAudit({
    tenantId: incident.tenantId,
    actorUserId: auth.userId,
    action: "incident.status_changed",
    entityType: "incident",
    entityId: incident.id,
    metadata: { from: incident.status, to, reference: incident.reference },
    ...meta,
  });
  await publishIncident("incident.updated", { ...incident, status: to });
  if (to === "escalated" || to === "resolved" || to === "cancelled") {
    const recipients = await staffRecipientIds(incident.tenantId, incident.stationId);
    await notifyUsers({
      tenantId: incident.tenantId,
      userIds: recipients,
      incidentId: incident.id,
      type: `incident.${to}`,
      title: `${incident.reference} ${to.replaceAll("_", " ")}`,
      body: `${incident.reference} is now ${to.replaceAll("_", " ")}.`,
    });
  }
  return getIncident(auth, incident.id);
}

export async function addCitizenLocation(
  incident: IncidentRecord,
  input: { latitude: number; longitude: number; accuracyMeters?: number; recordedAt?: string; userId?: string | null },
) {
  if (!ACTIVE_LOCATION_STATUSES.has(incident.status)) {
    throw new AppError("INCIDENT_CLOSED", "Location updates are closed for this report.", 409);
  }
  const recordedAt = trustedTimestamp(input.recordedAt);
  await prisma.citizenLocationUpdate.create({
    data: {
      tenantId: incident.tenantId,
      incidentId: incident.id,
      userId: input.userId ?? null,
      latitude: input.latitude,
      longitude: input.longitude,
      accuracyMeters: input.accuracyMeters ?? null,
      recordedAt,
    },
  });
  await prisma.incident.update({
    where: { id: incident.id },
    data: {
      lastLatitude: input.latitude,
      lastLongitude: input.longitude,
      lastAccuracyMeters: input.accuracyMeters ?? null,
      lastLocationAt: recordedAt,
    },
  });
  await setGeography("incidents", incident.id, input.longitude, input.latitude);
  await publishIncident("incident.updated", incident);
  return { data: { latitude: input.latitude, longitude: input.longitude, recordedAt: recordedAt.toISOString() } };
}

export async function addOwnLocation(
  auth: AuthPrincipal,
  incidentId: string,
  input: { latitude: number; longitude: number; accuracyMeters?: number },
) {
  const incident = await getIncidentForActor(auth, incidentId);
  if (auth.role !== "citizen" || incident.reporterUserId !== auth.userId) {
    throw new AppError("FORBIDDEN", "Only the reporting citizen can update this location.", 403);
  }
  return addCitizenLocation(incident, { ...input, userId: auth.userId });
}

export async function addTrackedLocation(
  token: string,
  input: { latitude: number; longitude: number; accuracyMeters?: number; recordedAt?: string },
) {
  const incident = await prisma.incident.findUnique({
    where: { trackingTokenHash: hashToken(token) },
    include: incidentDetailInclude,
  });
  if (!incident) throw new AppError("NOT_FOUND", "That tracking code was not found.", 404);
  return addCitizenLocation(incident, input);
}

export async function cancelTrackedIncident(
  token: string,
  input: { reference: string; reason: "false_alarm" | "safe_now" | "duplicate" },
  meta: RequestMeta,
) {
  const incident = await prisma.incident.findUnique({
    where: { trackingTokenHash: hashToken(token) },
    include: incidentDetailInclude,
  });
  if (!incident) throw new AppError("NOT_FOUND", "That tracking code was not found.", 404);
  if (!referencesMatch(incident.reference, input.reference)) {
    throw new AppError("CONFIRMATION_MISMATCH", "Type the report reference exactly to cancel it.", 400);
  }
  if (!cancellationAllowed(incident.status)) {
    throw new AppError(
      "CANCEL_CLOSED",
      "A response unit is already assigned. Use the station phone on this page if this was a false alarm.",
      409,
    );
  }
  const note = input.reason === "false_alarm" ? "Reporter marked this as a false alarm." : input.reason === "safe_now" ? "Reporter says they are safe." : "Reporter marked this as a duplicate.";
  await prisma.$transaction(async (tx) => {
    await tx.incident.update({ where: { id: incident.id }, data: { status: "cancelled" } });
    await tx.incidentStatusHistory.create({
      data: {
        tenantId: incident.tenantId,
        incidentId: incident.id,
        fromStatus: incident.status,
        toStatus: "cancelled",
        actorUserId: incident.reporterUserId,
        note,
      },
    });
  });
  await recordAudit({
    tenantId: incident.tenantId,
    actorUserId: incident.reporterUserId,
    action: "incident.cancelled_by_reporter",
    entityType: "incident",
    entityId: incident.id,
    metadata: { reference: incident.reference, reason: input.reason },
    ...meta,
  });
  await publishIncident("incident.updated", { ...incident, status: "cancelled" });
  const recipients = await staffRecipientIds(incident.tenantId, incident.stationId);
  await notifyUsers({
    tenantId: incident.tenantId,
    userIds: recipients,
    incidentId: incident.id,
    type: "incident.cancelled",
    title: `${incident.reference} cancelled`,
    body: note,
  });
  return trackByToken(token);
}

export async function exportIncidents(auth: AuthPrincipal, tenantId?: string) {
  if (!hasPermission(auth.role, "incidents:export")) {
    throw new AppError("FORBIDDEN", "You cannot export incidents.", 403);
  }
  const rows = await prisma.incident.findMany({
    where: incidentReadWhere(auth, tenantId),
    include: incidentListInclude,
    orderBy: { createdAt: "desc" },
    take: 1000,
  });
  return toCsv(
    [...INCIDENT_EXPORT_COLUMNS],
    rows.map((row) => [
      row.reference,
      row.createdAt.toISOString(),
      row.status,
      row.category,
      row.severity,
      row.station?.code ?? "",
      row.isSimulated,
    ]),
  );
}

export async function escalateIfStale(incidentId: string): Promise<void> {
  const incident = await prisma.incident.findUnique({ where: { id: incidentId } });
  if (!incident || !escalationTarget(incident.status)) return;
  const note = escalationNote(incident.status);
  if (!note) return;
  const updated = await prisma.incident.updateMany({
    where: { id: incidentId, status: incident.status },
    data: { status: "escalated" },
  });
  if (updated.count === 0) return;
  await prisma.incidentStatusHistory.create({
    data: {
      tenantId: incident.tenantId,
      incidentId: incident.id,
      fromStatus: incident.status,
      toStatus: "escalated",
      note,
    },
  });
  await recordAudit({
    tenantId: incident.tenantId,
    action: "incident.escalated",
    entityType: "incident",
    entityId: incident.id,
    metadata: { from: incident.status, source: "escalation-job", reference: incident.reference },
  });
  const recipients = await staffRecipientIds(incident.tenantId, incident.stationId);
  await notifyUsers({
    tenantId: incident.tenantId,
    userIds: recipients,
    incidentId: incident.id,
    type: "incident.escalated",
    title: `${incident.reference} escalated`,
    body: note,
  });
  await publishIncident("incident.updated", { ...incident, status: "escalated" });
}

function trustedTimestamp(value?: string): Date {
  if (!value) return new Date();
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return new Date();
  if (Math.abs(Date.now() - parsed.getTime()) > 10 * 60 * 1000) return new Date();
  return parsed;
}

function isUniqueTarget(error: unknown, fragment: string): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return false;
  const target = error.meta?.target;
  const text = Array.isArray(target) ? target.join(" ") : String(target ?? "");
  return text.includes(fragment);
}

async function rememberTrackingToken(clientRequestId: string, token: string): Promise<void> {
  try {
    await getRedis().set(`sos:token:${clientRequestId}`, token, "EX", 60 * 60 * 24);
  } catch {
    // The incident is stored. A retry can still find it, but the private link may be unavailable.
  }
}

async function recallTrackingToken(clientRequestId: string): Promise<string | null> {
  try {
    return await getRedis().get(`sos:token:${clientRequestId}`);
  } catch {
    return null;
  }
}

async function replaySos(incident: IncidentRecord, clientRequestId: string) {
  return {
    incident: toIncidentDto(incident, true),
    trackingToken: await recallTrackingToken(clientRequestId),
    alreadyReceived: true,
    simulation: true as const,
    station: {
      id: incident.station?.id ?? "",
      name: incident.station?.name ?? "Assigned station",
      code: incident.station?.code ?? "",
      command: incident.station?.name ?? "",
    },
    distanceMeters: 0,
    externalAlerts: { sms: "not_configured" as const, email: "not_configured" as const },
    commandIntegration: commandIntegrationStatus(true),
  };
}

async function syncAssignments(
  tx: Prisma.TransactionClient,
  incident: IncidentRecord,
  to: IncidentStatus,
  now: Date,
) {
  const open = incident.assignments.filter(
    (assignment) => assignment.status === "assigned" || assignment.status === "accepted",
  );
  if (to === "en_route" || to === "on_scene") {
    const unitStatus = to === "en_route" ? "en_route" : "on_scene";
    for (const assignment of open) {
      await tx.incidentAssignment.update({
        where: { id: assignment.id },
        data: { status: "accepted", acceptedAt: assignment.acceptedAt ?? now },
      });
      await tx.responseUnit.update({ where: { id: assignment.unitId }, data: { status: unitStatus } });
    }
    return;
  }
  if (to !== "resolved" && to !== "cancelled") return;
  for (const assignment of open) {
    await tx.incidentAssignment.update({
      where: { id: assignment.id },
      data: {
        status: to === "resolved" ? "completed" : "cancelled",
        completedAt: now,
      },
    });
    const remaining = await tx.incidentAssignment.count({
      where: {
        unitId: assignment.unitId,
        id: { not: assignment.id },
        status: { in: ["assigned", "accepted"] },
      },
    });
    if (remaining === 0) {
      await tx.responseUnit.update({ where: { id: assignment.unitId }, data: { status: "available" } });
    }
  }
}
