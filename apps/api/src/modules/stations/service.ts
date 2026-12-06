import { getConfig } from "../../config.js";
import { AppError } from "../../lib/errors.js";
import type { AuthPrincipal, RequestMeta } from "../../lib/principal.js";
import { containsTerm, sortDirection, type ListQuery } from "../../lib/list.js";
import { commandScope, tenantScope } from "../../lib/tenant.js";
import { blankToUndefined } from "../../lib/validate.js";
import { requireNigerianPhone } from "../../lib/phone.js";
import { prisma } from "../../plugins/prisma.js";
import { recordAudit } from "../audit/service.js";
import { setGeography } from "../geolocation/nearest-station.js";

export async function listCommands(auth: AuthPrincipal, query: Partial<ListQuery> = {}) {
  const term = containsTerm(query.q);
  return prisma.policeCommand.findMany({
    where: {
      ...tenantScope(auth, query.tenantId),
      ...(auth.role === "command_admin" && auth.commandId ? { id: auth.commandId } : {}),
      ...(term
        ? {
            OR: [
              { name: { contains: term, mode: "insensitive" } },
              { code: { contains: term, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    select: { id: true, tenantId: true, parentId: true, name: true, code: true, type: true },
    orderBy: { name: sortDirection(query.order) },
    take: query.limit ?? 100,
    skip: query.offset ?? 0,
  });
}

export async function listStations(auth: AuthPrincipal, query: Partial<ListQuery> = {}) {
  const stationId = auth.role === "station_admin" || auth.role === "dispatcher" || auth.role === "officer" ? auth.stationId : null;
  const term = containsTerm(query.q);
  const rows = await prisma.policeStation.findMany({
    where: {
      deletedAt: null,
      ...tenantScope(auth, query.tenantId),
      ...commandScope(auth),
      ...(stationId && auth.role !== "tenant_admin" && auth.role !== "platform_admin" ? { id: stationId } : {}),
      ...(term
        ? {
            OR: [
              { name: { contains: term, mode: "insensitive" } },
              { code: { contains: term, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      tenantId: true,
      commandId: true,
      name: true,
      code: true,
      address: true,
      phone: true,
      latitude: true,
      longitude: true,
      jurisdictionRadiusMeters: true,
      routingStrategy: true,
      status: true,
      isSimulated: true,
      command: { select: { id: true, name: true, code: true, type: true } },
    },
    orderBy: { name: "asc" },
    take: query.limit ?? 100,
    skip: query.offset ?? 0,
  });
  return rows;
}

export async function createStation(
  auth: AuthPrincipal,
  input: {
    commandId: string;
    tenantId?: string;
    name: string;
    code: string;
    address: string;
    phone?: string;
    latitude: number;
    longitude: number;
    jurisdictionRadiusMeters?: number;
    routingStrategy?: string;
  },
  meta: RequestMeta,
) {
  const command = await prisma.policeCommand.findUnique({ where: { id: input.commandId } });
  if (!command) throw new AppError("NOT_FOUND", "Command headquarters was not found.", 404);
  if (auth.role === "command_admin" && command.id !== auth.commandId) {
    throw new AppError("TENANT_FORBIDDEN", "You cannot add a station outside your command area.", 403);
  }
  if (auth.role !== "platform_admin" && command.tenantId !== auth.tenantId) {
    throw new AppError("TENANT_FORBIDDEN", "You cannot add a station to another command.", 403);
  }
  if (input.tenantId && input.tenantId !== command.tenantId) {
    throw new AppError("VALIDATION_ERROR", "That headquarters does not belong to the selected command.", 400);
  }
  const tenantId = command.tenantId;

  const phone = blankToUndefined(input.phone);
  const station = await prisma.policeStation.create({
    data: {
      tenantId,
      commandId: command.id,
      name: input.name,
      code: input.code,
      address: input.address,
      phone: phone ? requireNigerianPhone(phone) : null,
      latitude: input.latitude,
      longitude: input.longitude,
      jurisdictionRadiusMeters: input.jurisdictionRadiusMeters ?? 5000,
      routingStrategy: input.routingStrategy ?? "gps_availability",
      status: "active",
      isSimulated: getConfig().simulationMode,
    },
  });
  await setGeography("police_stations", station.id, input.longitude, input.latitude);
  await recordAudit({
    tenantId,
    actorUserId: auth.userId,
    action: "station.created",
    entityType: "station",
    entityId: station.id,
    metadata: { code: station.code, simulated: station.isSimulated },
    ...meta,
  });
  return station;
}

async function stationForManager(auth: AuthPrincipal, stationId: string) {
  const station = await prisma.policeStation.findFirst({ where: { id: stationId, deletedAt: null } });
  if (!station) throw new AppError("NOT_FOUND", "Station not found.", 404);
  if (auth.role === "command_admin" && station.commandId !== auth.commandId) {
    throw new AppError("NOT_FOUND", "Station not found in this command area.", 404);
  }
  if (auth.role !== "platform_admin" && station.tenantId !== auth.tenantId) {
    throw new AppError("NOT_FOUND", "Station not found.", 404);
  }
  if ((auth.role === "station_admin" || auth.role === "dispatcher") && auth.stationId && station.id !== auth.stationId) {
    throw new AppError("NOT_FOUND", "Station not found.", 404);
  }
  return station;
}

export async function getStation(auth: AuthPrincipal, stationId: string) {
  const station = await stationForManager(auth, stationId);
  const [units, personnel, incidents] = await Promise.all([
    prisma.responseUnit.findMany({
      where: { stationId: station.id, deletedAt: null },
      select: { id: true, callSign: true, type: true, status: true, shiftLabel: true, isSimulated: true, lastLocationAt: true },
      orderBy: { callSign: "asc" },
    }),
    prisma.user.findMany({
      where: { stationId: station.id, deletedAt: null },
      select: { id: true, fullName: true, email: true, roleKey: true, status: true },
      orderBy: { fullName: "asc" },
    }),
    prisma.incident.findMany({
      where: { stationId: station.id },
      select: { id: true, reference: true, status: true, category: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
  ]);
  return {
    data: {
      id: station.id,
      tenantId: station.tenantId,
      commandId: station.commandId,
      name: station.name,
      code: station.code,
      address: station.address,
      phone: station.phone,
      latitude: station.latitude,
      longitude: station.longitude,
      jurisdictionRadiusMeters: station.jurisdictionRadiusMeters,
      routingStrategy: station.routingStrategy,
      status: station.status,
      isSimulated: station.isSimulated,
      units,
      personnel,
      incidents: incidents.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
    },
  };
}

export async function updateStation(
  auth: AuthPrincipal,
  stationId: string,
  input: {
    name?: string;
    code?: string;
    address?: string;
    phone?: string;
    latitude?: number;
    longitude?: number;
    jurisdictionRadiusMeters?: number;
    routingStrategy?: string;
    commandId?: string;
  },
  meta: RequestMeta,
) {
  const station = await stationForManager(auth, stationId);
  if (auth.role === "dispatcher") throw new AppError("FORBIDDEN", "You cannot edit station details.", 403);
  if (input.commandId) {
    const command = await prisma.policeCommand.findFirst({ where: { id: input.commandId, tenantId: station.tenantId } });
    if (!command) throw new AppError("NOT_FOUND", "Command area not found.", 404);
    if (auth.role === "command_admin" && command.id !== auth.commandId) {
      throw new AppError("FORBIDDEN", "You cannot move a station outside your command area.", 403);
    }
  }
  const phone = input.phone === undefined ? undefined : input.phone ? requireNigerianPhone(input.phone) : null;
  const updated = await prisma.policeStation.update({
    where: { id: station.id },
    data: {
      name: input.name,
      code: input.code,
      address: input.address,
      phone,
      latitude: input.latitude,
      longitude: input.longitude,
      jurisdictionRadiusMeters: input.jurisdictionRadiusMeters,
      routingStrategy: input.routingStrategy,
      commandId: input.commandId,
    },
  });
  if (input.latitude != null && input.longitude != null) {
    await setGeography("police_stations", station.id, input.longitude, input.latitude);
  }
  await recordAudit({
    tenantId: station.tenantId,
    actorUserId: auth.userId,
    action: "station.updated",
    entityType: "station",
    entityId: station.id,
    metadata: { code: updated.code },
    ...meta,
  });
  return updated;
}

export async function setStationStatus(auth: AuthPrincipal, stationId: string, status: "active" | "inactive", meta: RequestMeta) {
  const station = await stationForManager(auth, stationId);
  if (auth.role === "dispatcher" || auth.role === "officer") {
    throw new AppError("FORBIDDEN", "You cannot change station status.", 403);
  }
  const updated = await prisma.policeStation.update({ where: { id: station.id }, data: { status } });
  await recordAudit({
    tenantId: station.tenantId,
    actorUserId: auth.userId,
    action: "station.status_changed",
    entityType: "station",
    entityId: station.id,
    metadata: { status, code: station.code },
    ...meta,
  });
  return updated;
}
