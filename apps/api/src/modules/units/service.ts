import type { IncidentStatus, UnitStatus } from "@prisma/client";
import { hasPermission } from "@resqlink/shared";
import { getConfig } from "../../config.js";
import { AppError } from "../../lib/errors.js";
import type { AuthPrincipal, RequestMeta } from "../../lib/principal.js";
import { containsTerm, type ListQuery } from "../../lib/list.js";
import { tenantScope } from "../../lib/tenant.js";
import { prisma } from "../../plugins/prisma.js";
import { realtime, type RealtimeEvent } from "../../realtime/hub.js";
import { recordAudit } from "../audit/service.js";
import { setGeography } from "../geolocation/nearest-station.js";

async function publishUnit(
  unit: { id: string; tenantId: string; stationId: string },
  event: RealtimeEvent,
): Promise<void> {
  const station = await prisma.policeStation.findUnique({ where: { id: unit.stationId }, select: { commandId: true } });
  const rooms = [`tenant:${unit.tenantId}`, `station:${unit.stationId}`, `unit:${unit.id}`];
  if (station?.commandId) rooms.push(`command:${station.commandId}`);
  await Promise.all(rooms.map((room) => realtime.publish(room, event)));
}

const unitSelect = {
  id: true,
  tenantId: true,
  stationId: true,
  callSign: true,
  type: true,
  status: true,
  latitude: true,
  longitude: true,
  lastLocationAt: true,
  shiftLabel: true,
  isSimulated: true,
  station: { select: { id: true, name: true, code: true, status: true, isSimulated: true } },
  officers: { where: { deletedAt: null }, select: { id: true, fullName: true, status: true } },
  currentIncidents: {
    where: { status: { notIn: ["resolved", "cancelled"] as IncidentStatus[] } },
    select: { id: true, reference: true, status: true },
    take: 1,
  },
};

export async function listUnits(auth: AuthPrincipal, query: Partial<ListQuery> & { status?: UnitStatus } = {}) {
  const stationScoped = auth.role === "dispatcher" || auth.role === "station_admin" || auth.role === "officer";
  const term = containsTerm(query.q);
  return prisma.responseUnit.findMany({
    where: {
      deletedAt: null,
      ...tenantScope(auth, query.tenantId),
      ...(auth.role === "command_admin" && auth.commandId ? { station: { commandId: auth.commandId } } : {}),
      ...(stationScoped && auth.stationId ? { stationId: auth.stationId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(term ? { callSign: { contains: term, mode: "insensitive" } } : {}),
    },
    select: unitSelect,
    orderBy: { callSign: "asc" },
  });
}

export async function createUnit(
  auth: AuthPrincipal,
  input: { stationId: string; tenantId?: string; callSign: string; type: "patrol" | "rapid_response" | "motorcycle" | "foot" | "ambulance_liaison"; shiftLabel?: string },
  meta: RequestMeta,
) {
  const station = await prisma.policeStation.findUnique({ where: { id: input.stationId } });
  if (!station || station.deletedAt) throw new AppError("NOT_FOUND", "Station not found.", 404);
  if (auth.role === "command_admin" && station.commandId !== auth.commandId) {
    throw new AppError("NOT_FOUND", "Station not found in this command area.", 404);
  }
  if (auth.role !== "platform_admin" && station.tenantId !== auth.tenantId) {
    throw new AppError("NOT_FOUND", "Station not found in this command.", 404);
  }
  if (input.tenantId && input.tenantId !== station.tenantId) {
    throw new AppError("VALIDATION_ERROR", "That station does not belong to the selected command.", 400);
  }
  const tenantId = station.tenantId;
  if (auth.role === "station_admin" && auth.stationId !== station.id) {
    throw new AppError("FORBIDDEN", "You can only add units to your station.", 403);
  }
  try {
    const unit = await prisma.responseUnit.create({
      data: {
        tenantId,
        stationId: station.id,
        callSign: input.callSign,
        type: input.type,
        shiftLabel: input.shiftLabel?.trim() || null,
        status: "available",
        isSimulated: getConfig().simulationMode || station.isSimulated,
      },
      select: unitSelect,
    });
    await recordAudit({
      tenantId,
      actorUserId: auth.userId,
      action: "unit.created",
      entityType: "unit",
      entityId: unit.id,
      metadata: { callSign: unit.callSign, simulated: unit.isSimulated },
      ...meta,
    });
    return unit;
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      throw new AppError("CALLSIGN_IN_USE", "That call sign is already in use.", 409);
    }
    throw error;
  }
}

export async function updateUnitLocation(
  auth: AuthPrincipal,
  unitId: string,
  input: { latitude: number; longitude: number; accuracyMeters?: number },
  meta: RequestMeta,
) {
  const unit = await prisma.responseUnit.findUnique({ where: { id: unitId } });
  if (!unit) throw new AppError("NOT_FOUND", "Response unit not found.", 404);
  if (auth.role !== "platform_admin" && unit.tenantId !== auth.tenantId) {
    throw new AppError("NOT_FOUND", "Response unit not found.", 404);
  }
  const managing = hasPermission(auth.role, "units:manage");
  if (!managing && auth.unitId !== unit.id) {
    throw new AppError("FORBIDDEN", "You can only update your own unit location.", 403);
  }
  const now = new Date();
  const updated = await prisma.responseUnit.update({
    where: { id: unit.id },
    data: { latitude: input.latitude, longitude: input.longitude, lastLocationAt: now },
    select: unitSelect,
  });
  await setGeography("response_units", unit.id, input.longitude, input.latitude);
  await publishUnit(unit, {
    type: "unit.location",
    data: { id: unit.id, tenantId: unit.tenantId, latitude: input.latitude, longitude: input.longitude, callSign: unit.callSign },
  });
  await recordAudit({
    tenantId: unit.tenantId,
    actorUserId: auth.userId,
    action: "unit.location_updated",
    entityType: "unit",
    entityId: unit.id,
    metadata: { callSign: unit.callSign },
    ...meta,
  });
  return updated;
}

export async function updateUnitStatus(
  auth: AuthPrincipal,
  unitId: string,
  status: UnitStatus,
  meta: RequestMeta,
) {
  const unit = await prisma.responseUnit.findUnique({ where: { id: unitId } });
  if (!unit) throw new AppError("NOT_FOUND", "Response unit not found.", 404);
  if (auth.role !== "platform_admin" && unit.tenantId !== auth.tenantId) {
    throw new AppError("NOT_FOUND", "Response unit not found.", 404);
  }
  if (!hasPermission(auth.role, "units:manage")) {
    throw new AppError("FORBIDDEN", "You cannot change unit status.", 403);
  }
  const updated = await prisma.responseUnit.update({
    where: { id: unit.id },
    data: { status },
    select: unitSelect,
  });
  await publishUnit(unit, {
    type: "unit.updated",
    data: { id: unit.id, tenantId: unit.tenantId, status },
  });
  await recordAudit({
    tenantId: unit.tenantId,
    actorUserId: auth.userId,
    action: "unit.status_changed",
    entityType: "unit",
    entityId: unit.id,
    metadata: { from: unit.status, to: status, callSign: unit.callSign },
    ...meta,
  });
  return updated;
}

export async function updateUnit(
  auth: AuthPrincipal,
  unitId: string,
  input: { shiftLabel?: string; stationId?: string },
  meta: RequestMeta,
) {
  const unit = await prisma.responseUnit.findUnique({ where: { id: unitId } });
  if (!unit || unit.deletedAt) throw new AppError("NOT_FOUND", "Response unit not found.", 404);
  if (auth.role !== "platform_admin" && unit.tenantId !== auth.tenantId) {
    throw new AppError("NOT_FOUND", "Response unit not found.", 404);
  }
  if (!hasPermission(auth.role, "units:manage")) {
    throw new AppError("FORBIDDEN", "You cannot edit response units.", 403);
  }
  if (input.stationId) {
    const station = await prisma.policeStation.findFirst({ where: { id: input.stationId, tenantId: unit.tenantId, deletedAt: null } });
    if (!station) throw new AppError("NOT_FOUND", "Station not found.", 404);
    if (auth.role === "station_admin" && auth.stationId !== station.id) {
      throw new AppError("FORBIDDEN", "You can only keep units at your station.", 403);
    }
  }
  const updated = await prisma.responseUnit.update({
    where: { id: unit.id },
    data: {
      shiftLabel: input.shiftLabel === undefined ? undefined : input.shiftLabel.trim() || null,
      stationId: input.stationId,
    },
    select: unitSelect,
  });
  await recordAudit({
    tenantId: unit.tenantId,
    actorUserId: auth.userId,
    action: "unit.updated",
    entityType: "unit",
    entityId: unit.id,
    metadata: { callSign: unit.callSign },
    ...meta,
  });
  return updated;
}
