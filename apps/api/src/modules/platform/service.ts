import { permissionsFor, ROLE_KEYS, ROLE_LABELS, type RoleKey } from "@resqlink/shared";
import { getConfig } from "../../config.js";
import { commandIntegrationStatus } from "../integrations/command.js";
import { smsGatewayLabel, webPushGatewayLabel } from "../notifications/adapters.js";
import { AppError } from "../../lib/errors.js";
import type { AuthPrincipal, RequestMeta } from "../../lib/principal.js";
import { blankToUndefined } from "../../lib/validate.js";
import { prisma } from "../../plugins/prisma.js";
import { recordAudit } from "../audit/service.js";
import { systemStatus } from "../system/routes.js";
import { createUser } from "../users/service.js";

function assertPlatform(auth: AuthPrincipal) {
  if (auth.role !== "platform_admin") {
    throw new AppError("FORBIDDEN", "Platform controls are limited to the SaaS Super Admin.", 403);
  }
}

function day(value: string | undefined): Date | null {
  if (!value) return null;
  return new Date(`${value}T00:00:00.000Z`);
}

async function requireTenant(tenantId: string) {
  const tenant = await prisma.tenant.findFirst({
    where: { id: tenantId, deletedAt: null },
    include: { settings: true },
  });
  if (!tenant) throw new AppError("NOT_FOUND", "Tenant not found.", 404);
  return tenant;
}

export async function platformOverview() {
  const [tenants, users, stations, units, simulatedIncidents, operationalIncidents, health] = await Promise.all([
    prisma.tenant.groupBy({ by: ["status"], where: { deletedAt: null }, _count: { _all: true } }),
    prisma.user.count({ where: { deletedAt: null, roleKey: { not: "citizen" } } }),
    prisma.policeStation.count({ where: { deletedAt: null } }),
    prisma.responseUnit.count({ where: { deletedAt: null } }),
    prisma.incident.count({ where: { isSimulated: true } }),
    prisma.incident.count({ where: { isSimulated: false } }),
    systemStatus(),
  ]);
  return {
    data: {
      tenants: tenants.map((row) => ({ status: row.status, count: row._count._all })),
      staffUsers: users,
      stations,
      units,
      incidents: { simulated: simulatedIncidents, operational: operationalIncidents },
      health: {
        database: health.database,
        postgis: health.postgis,
        redis: health.redis,
        queueFailed: health.queue.failed,
        simulationMode: health.simulationMode,
        emailGateway: health.emailGateway,
        smsGateway: health.smsGateway,
        commandIntegration: health.commandIntegration,
      },
    },
  };
}

export async function tenantUsage(auth: AuthPrincipal, tenantId: string, meta: RequestMeta) {
  assertPlatform(auth);
  const tenant = await requireTenant(tenantId);
  const [users, stations, units, simulatedIncidents, operationalIncidents, admins] = await Promise.all([
    prisma.user.count({ where: { tenantId, deletedAt: null } }),
    prisma.policeStation.count({ where: { tenantId, deletedAt: null } }),
    prisma.responseUnit.count({ where: { tenantId, deletedAt: null } }),
    prisma.incident.count({ where: { tenantId, isSimulated: true } }),
    prisma.incident.count({ where: { tenantId, isSimulated: false } }),
    prisma.user.findMany({
      where: { tenantId, roleKey: "tenant_admin", deletedAt: null },
      select: { id: true, fullName: true, email: true, status: true },
      orderBy: { fullName: "asc" },
    }),
  ]);
  await recordAudit({
    tenantId,
    actorUserId: auth.userId,
    action: "platform.tenant_viewed",
    entityType: "tenant",
    entityId: tenantId,
    ...meta,
  });
  return {
    data: {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      region: tenant.region,
      status: tenant.status,
      settings: tenant.settings,
      usage: { users, stations, units, simulatedIncidents, operationalIncidents },
      administrators: admins,
    },
  };
}

export async function updateTenantProfile(
  auth: AuthPrincipal,
  tenantId: string,
  input: { name?: string; region?: string },
  meta: RequestMeta,
) {
  assertPlatform(auth);
  await requireTenant(tenantId);
  const tenant = await prisma.tenant.update({
    where: { id: tenantId },
    data: { name: input.name, region: input.region },
    select: { id: true, name: true, region: true, status: true },
  });
  await recordAudit({
    tenantId,
    actorUserId: auth.userId,
    action: "platform.tenant_updated",
    entityType: "tenant",
    entityId: tenantId,
    metadata: { name: tenant.name, region: tenant.region },
    ...meta,
  });
  return { data: tenant };
}

export async function updateTenantFeatures(
  auth: AuthPrincipal,
  tenantId: string,
  input: { simulationMode?: boolean; sosEnabled?: boolean; escalationMinutes?: number; supportPhone?: string; brandingName?: string },
  meta: RequestMeta,
) {
  assertPlatform(auth);
  await requireTenant(tenantId);
  const settings = await prisma.tenantSettings.update({
    where: { tenantId },
    data: {
      simulationMode: input.simulationMode,
      sosEnabled: input.sosEnabled,
      escalationMinutes: input.escalationMinutes,
      supportPhone: input.supportPhone === undefined ? undefined : blankToUndefined(input.supportPhone) ?? null,
      brandingName: input.brandingName === undefined ? undefined : blankToUndefined(input.brandingName) ?? null,
    },
  });
  await recordAudit({
    tenantId,
    actorUserId: auth.userId,
    action: "platform.tenant_features_updated",
    entityType: "tenant",
    entityId: tenantId,
    metadata: { sosEnabled: settings.sosEnabled, simulationMode: settings.simulationMode, escalationMinutes: settings.escalationMinutes },
    ...meta,
  });
  return { data: settings };
}

export async function updateTenantContract(
  auth: AuthPrincipal,
  tenantId: string,
  input: { contractStatus: string; contractReference?: string; contractStartsOn?: string; contractEndsOn?: string; contractNotes?: string },
  meta: RequestMeta,
) {
  assertPlatform(auth);
  await requireTenant(tenantId);
  const settings = await prisma.tenantSettings.update({
    where: { tenantId },
    data: {
      contractStatus: input.contractStatus,
      contractReference: input.contractReference === undefined ? undefined : blankToUndefined(input.contractReference) ?? null,
      contractStartsOn: input.contractStartsOn === undefined ? undefined : day(input.contractStartsOn),
      contractEndsOn: input.contractEndsOn === undefined ? undefined : day(input.contractEndsOn),
      contractNotes: input.contractNotes === undefined ? undefined : blankToUndefined(input.contractNotes) ?? null,
    },
  });
  await recordAudit({
    tenantId,
    actorUserId: auth.userId,
    action: "platform.tenant_contract_updated",
    entityType: "tenant",
    entityId: tenantId,
    metadata: { contractStatus: settings.contractStatus, contractReference: settings.contractReference },
    ...meta,
  });
  return { data: { contractStatus: settings.contractStatus, contractReference: settings.contractReference } };
}

export async function setTenantAccess(auth: AuthPrincipal, tenantId: string, status: "active" | "suspended", meta: RequestMeta) {
  assertPlatform(auth);
  await requireTenant(tenantId);
  const tenant = await prisma.tenant.update({ where: { id: tenantId }, data: { status }, select: { id: true, status: true, name: true } });
  if (status === "suspended") {
    const users = await prisma.user.findMany({ where: { tenantId }, select: { id: true } });
    if (users.length > 0) {
      await prisma.refreshSession.updateMany({
        where: { userId: { in: users.map((user) => user.id) }, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
  }
  await recordAudit({
    tenantId,
    actorUserId: auth.userId,
    action: status === "suspended" ? "platform.tenant_suspended" : "platform.tenant_activated",
    entityType: "tenant",
    entityId: tenantId,
    ...meta,
  });
  return { data: tenant };
}

export async function assignTenantAdministrator(
  auth: AuthPrincipal,
  tenantId: string,
  input: { fullName: string; email: string; password: string; phone?: string },
  meta: RequestMeta,
) {
  assertPlatform(auth);
  await requireTenant(tenantId);
  const user = await createUser(auth, { ...input, role: "tenant_admin", tenantId }, meta);
  await recordAudit({
    tenantId,
    actorUserId: auth.userId,
    action: "platform.tenant_admin_assigned",
    entityType: "user",
    entityId: user.id,
    metadata: { email: user.email },
    ...meta,
  });
  return { data: { id: user.id, email: user.email, fullName: user.fullName, role: user.role } };
}

export async function listPlatformCommands() {
  const rows = await prisma.policeCommand.findMany({
    select: {
      id: true,
      name: true,
      code: true,
      type: true,
      tenantId: true,
      tenant: { select: { name: true, slug: true, region: true } },
      _count: { select: { stations: true } },
    },
    orderBy: [{ tenant: { name: "asc" } }, { name: "asc" }],
  });
  return {
    data: rows.map(({ _count, ...row }) => ({
      ...row,
      stations: _count.stations,
    })),
  };
}

export async function createCommand(
  auth: AuthPrincipal,
  input: { tenantId: string; name: string; code: string; type: "state" | "area" | "division"; parentId?: string },
  meta: RequestMeta,
) {
  assertPlatform(auth);
  await requireTenant(input.tenantId);
  if (input.parentId) {
    const parent = await prisma.policeCommand.findFirst({ where: { id: input.parentId, tenantId: input.tenantId } });
    if (!parent) throw new AppError("NOT_FOUND", "Parent command was not found in this tenant.", 404);
  }
  try {
    const command = await prisma.policeCommand.create({
      data: { tenantId: input.tenantId, name: input.name, code: input.code, type: input.type, parentId: input.parentId || null },
      select: { id: true, name: true, code: true, type: true, tenantId: true },
    });
    await recordAudit({
      tenantId: input.tenantId,
      actorUserId: auth.userId,
      action: "platform.command_created",
      entityType: "command",
      entityId: command.id,
      metadata: { code: command.code },
      ...meta,
    });
    return { data: command };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      throw new AppError("CODE_IN_USE", "That command code is already used in this tenant.", 409);
    }
    throw error;
  }
}

export async function updateCommand(
  auth: AuthPrincipal,
  commandId: string,
  input: { name?: string; code?: string; type?: "state" | "area" | "division" },
  meta: RequestMeta,
) {
  assertPlatform(auth);
  const existing = await prisma.policeCommand.findUnique({ where: { id: commandId } });
  if (!existing) throw new AppError("NOT_FOUND", "Command not found.", 404);
  const command = await prisma.policeCommand.update({
    where: { id: commandId },
    data: input,
    select: { id: true, name: true, code: true, type: true, tenantId: true },
  });
  await recordAudit({
    tenantId: command.tenantId,
    actorUserId: auth.userId,
    action: "platform.command_updated",
    entityType: "command",
    entityId: command.id,
    metadata: { code: command.code },
    ...meta,
  });
  return { data: command };
}

export function roleCatalog() {
  return {
    data: ROLE_KEYS.map((key) => ({
      key,
      label: ROLE_LABELS[key as RoleKey],
      permissions: permissionsFor(key as RoleKey),
      editable: false,
    })),
    meta: { source: "role_catalog", note: "Permissions follow the role. They are not granted individually." },
  };
}

export async function contractRegister() {
  const rows = await prisma.tenant.findMany({
    where: { deletedAt: null },
    select: {
      id: true,
      name: true,
      slug: true,
      region: true,
      status: true,
      settings: {
        select: { contractStatus: true, contractReference: true, contractStartsOn: true, contractEndsOn: true, contractNotes: true },
      },
    },
    orderBy: { name: "asc" },
  });
  return {
    data: rows.map((row) => ({
      ...row,
      settings: row.settings
        ? {
            ...row.settings,
            contractStartsOn: row.settings.contractStartsOn?.toISOString().slice(0, 10) ?? null,
            contractEndsOn: row.settings.contractEndsOn?.toISOString().slice(0, 10) ?? null,
          }
        : null,
    })),
    meta: { billingProvider: "not_configured" },
  };
}

export async function getPlatformConfiguration() {
  const config = getConfig();
  const stored = await prisma.platformConfig.upsert({
    where: { id: "platform" },
    update: {},
    create: { id: "platform" },
  });
  return {
    data: {
      maintenanceMessage: stored.maintenanceMessage,
      supportContact: stored.supportContact,
      simulationMode: config.simulationMode,
      emailGateway: "not_configured",
      smsGateway: smsGatewayLabel(config.smsProvider, config.smsHttpUrl),
      webPush: webPushGatewayLabel(config.webPushPublicKey, config.webPushPrivateKey, config.webPushSubject),
      commandIntegration: commandIntegrationStatus(config.simulationMode),
    },
  };
}

export async function updatePlatformConfiguration(
  auth: AuthPrincipal,
  input: { maintenanceMessage: string; supportContact: string },
  meta: RequestMeta,
) {
  assertPlatform(auth);
  const stored = await prisma.platformConfig.upsert({
    where: { id: "platform" },
    update: input,
    create: { id: "platform", ...input },
  });
  await recordAudit({
    actorUserId: auth.userId,
    action: "platform.configuration_updated",
    entityType: "platform_config",
    entityId: stored.id,
    ...meta,
  });
  return { data: { maintenanceMessage: stored.maintenanceMessage, supportContact: stored.supportContact } };
}

export async function notificationMonitor() {
  const [byChannel, undelivered, recent] = await Promise.all([
    prisma.notification.groupBy({ by: ["channel"], _count: { _all: true } }),
    prisma.notification.count({
      where: { channel: { not: "in_app" }, deliveryStatus: { in: ["queued", "failed"] } },
    }),
    prisma.notification.findMany({
      orderBy: { createdAt: "desc" },
      take: 30,
      select: {
        id: true,
        type: true,
        channel: true,
        createdAt: true,
        deliveredAt: true,
        deliveryStatus: true,
        failureReason: true,
        readAt: true,
        tenant: { select: { name: true } },
      },
    }),
  ]);
  const config = getConfig();
  return {
    data: {
      byChannel: byChannel.map((row) => ({ channel: row.channel, count: row._count._all })),
      externalUndelivered: undelivered,
      recent: recent.map((row) => ({
        id: row.id,
        type: row.type,
        channel: row.channel,
        tenant: row.tenant.name,
        createdAt: row.createdAt.toISOString(),
        deliveredAt: row.deliveredAt?.toISOString() ?? null,
        deliveryStatus: row.deliveryStatus,
        failureReason: row.failureReason,
        readAt: row.readAt?.toISOString() ?? null,
      })),
    },
    meta: {
      emailGateway: "not_configured",
      smsGateway: smsGatewayLabel(config.smsProvider, config.smsHttpUrl),
      webPush: webPushGatewayLabel(config.webPushPublicKey, config.webPushPrivateKey, config.webPushSubject),
      bodiesOmitted: true,
      acknowledgement: "A published dashboard alert is not a dispatcher acknowledgement.",
    },
  };
}

export async function platformHealth() {
  return { data: await systemStatus() };
}

export async function lookupIncident(auth: AuthPrincipal, reference: string, meta: RequestMeta) {
  assertPlatform(auth);
  const incident = await prisma.incident.findUnique({
    where: { reference },
    select: {
      id: true,
      reference: true,
      status: true,
      category: true,
      severity: true,
      isSimulated: true,
      createdAt: true,
      acknowledgedAt: true,
      resolvedAt: true,
      tenant: { select: { id: true, name: true, slug: true, region: true } },
      station: { select: { code: true, name: true } },
      currentUnit: { select: { callSign: true, status: true } },
    },
  });
  if (!incident) throw new AppError("NOT_FOUND", "No incident uses that reference.", 404);
  await recordAudit({
    tenantId: incident.tenant.id,
    actorUserId: auth.userId,
    action: "platform.support_lookup",
    entityType: "incident",
    entityId: incident.id,
    metadata: { reference, fields: "status-only" },
    ...meta,
  });
  return {
    data: {
      ...incident,
      createdAt: incident.createdAt.toISOString(),
      acknowledgedAt: incident.acknowledgedAt?.toISOString() ?? null,
      resolvedAt: incident.resolvedAt?.toISOString() ?? null,
    },
  };
}

export async function lookupUser(auth: AuthPrincipal, email: string, meta: RequestMeta) {
  assertPlatform(auth);
  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      fullName: true,
      email: true,
      roleKey: true,
      status: true,
      lastLoginAt: true,
      tenant: { select: { id: true, name: true, status: true } },
    },
  });
  if (!user) throw new AppError("NOT_FOUND", "No account uses that email.", 404);
  await recordAudit({
    tenantId: user.tenant?.id,
    actorUserId: auth.userId,
    action: "platform.support_lookup",
    entityType: "user",
    entityId: user.id,
    metadata: { email },
    ...meta,
  });
  return {
    data: {
      ...user,
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    },
  };
}
