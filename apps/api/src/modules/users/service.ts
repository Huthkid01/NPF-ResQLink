import {
  STATION_SCOPED_ROLES,
  canCreateRole,
  isRoleKey,
  type RoleKey,
} from "@resqlink/shared";
import { AppError } from "../../lib/errors.js";
import type { AuthPrincipal, RequestMeta } from "../../lib/principal.js";
import { hashPassword } from "../../lib/password.js";
import { requireNigerianPhone } from "../../lib/phone.js";
import { containsTerm, sortDirection, type ListQuery } from "../../lib/list.js";
import { resolveTenantId } from "../../lib/tenant.js";
import { blankToUndefined } from "../../lib/validate.js";
import { getConfig } from "../../config.js";
import { hashToken, newToken } from "../../lib/tokens.js";
import { prisma } from "../../plugins/prisma.js";
import { recordAudit } from "../audit/service.js";
import { revokeAllSessions } from "../auth/service.js";

const publicSelect = {
  id: true,
  email: true,
  fullName: true,
  phone: true,
  roleKey: true,
  status: true,
  tenantId: true,
  commandId: true,
  stationId: true,
  unitId: true,
  lastLoginAt: true,
  createdAt: true,
  station: { select: { id: true, name: true, code: true } },
  unit: { select: { id: true, callSign: true } },
} as const;

function toUserDto(user: {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  roleKey: string;
  status: string;
  tenantId: string | null;
  commandId: string | null;
  stationId: string | null;
  unitId: string | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  station: { id: string; name: string; code: string } | null;
  unit: { id: string; callSign: string } | null;
}) {
  return {
    ...user,
    role: user.roleKey,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
  };
}

export async function listUsers(auth: AuthPrincipal, query: Partial<ListQuery> = {}) {
  const tenantId = resolveTenantId(auth, query.tenantId);
  const term = containsTerm(query.q);
  const direction = sortDirection(query.order);
  const orderBy =
    query.sort === "email"
      ? { email: direction }
      : query.sort === "createdAt"
        ? { createdAt: direction }
        : { fullName: direction };
  const where = {
    deletedAt: null,
    ...(tenantId ? { tenantId } : {}),
    ...(auth.role === "station_admin" && auth.stationId ? { stationId: auth.stationId } : {}),
    ...(auth.role === "command_admin" && auth.commandId
      ? { OR: [{ commandId: auth.commandId }, { station: { commandId: auth.commandId } }] }
      : {}),
    roleKey: { not: "platform_admin" },
    ...(term
      ? {
          AND: [
            {
              OR: [
                { fullName: { contains: term, mode: "insensitive" as const } },
                { email: { contains: term, mode: "insensitive" as const } },
              ],
            },
          ],
        }
      : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      select: publicSelect,
      orderBy,
      take: query.limit ?? 100,
      skip: query.offset ?? 0,
    }),
  ]);
  return { data: rows.map(toUserDto), meta: { total, limit: query.limit ?? 100, offset: query.offset ?? 0 } };
}

export async function createUser(
  auth: AuthPrincipal,
  input: {
    fullName: string;
    email: string;
    password: string;
    phone?: string;
    role: RoleKey;
    tenantId?: string;
    commandId?: string;
    stationId?: string;
    unitId?: string;
  },
  meta: RequestMeta,
) {
  if (!canCreateRole(auth.role, input.role)) {
    throw new AppError("FORBIDDEN", "You cannot create that role.", 403);
  }
  if (!isRoleKey(input.role) || input.role === "citizen" || input.role === "platform_admin") {
    throw new AppError("VALIDATION_ERROR", "That role cannot be created here.", 400);
  }

  const tenantId = auth.role === "platform_admin" ? input.tenantId : auth.tenantId;
  if (!tenantId) {
    throw new AppError("VALIDATION_ERROR", "Choose a command for this user.", 400, [
      { path: "tenantId", message: "A command is required." },
    ]);
  }
  if (auth.role !== "platform_admin" && input.tenantId && input.tenantId !== auth.tenantId) {
    throw new AppError("TENANT_FORBIDDEN", "You cannot create users in another command.", 403);
  }

  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, status: true } });
  if (!tenant || tenant.status === "suspended") {
    throw new AppError("NOT_FOUND", "Command not found.", 404);
  }

  let stationId = input.stationId ?? null;
  if (auth.role === "station_admin") {
    if (!auth.stationId) throw new AppError("STATION_REQUIRED", "Your account is not assigned to a station.", 403);
    stationId = auth.stationId;
  }
  if (STATION_SCOPED_ROLES.includes(input.role) && input.role !== "dispatcher" && !stationId) {
    throw new AppError("VALIDATION_ERROR", "Choose a station for this user.", 400, [
      { path: "stationId", message: "A station is required for this role." },
    ]);
  }
  if (input.role === "tenant_admin" || input.role === "auditor") stationId = null;

  let commandId = input.role === "command_admin" ? input.commandId ?? null : null;
  if (auth.role === "command_admin") {
    if (!auth.commandId) throw new AppError("COMMAND_REQUIRED", "This account is not assigned to a command area.", 403);
    commandId = auth.commandId;
  }
  if (input.role === "command_admin" && !commandId) {
    throw new AppError("VALIDATION_ERROR", "Choose a command area for this user.", 400, [
      { path: "commandId", message: "A command area is required." },
    ]);
  }
  if (commandId) {
    const command = await prisma.policeCommand.findFirst({ where: { id: commandId, tenantId }, select: { id: true } });
    if (!command) throw new AppError("NOT_FOUND", "Command area not found.", 404);
  }

  if (stationId) {
    const station = await prisma.policeStation.findFirst({
      where: { id: stationId, tenantId, deletedAt: null, ...(commandId ? { commandId } : {}) },
      select: { id: true, commandId: true },
    });
    if (!station) throw new AppError("NOT_FOUND", "Station not found in this command.", 404);
  }

  let unitId: string | null = input.unitId ?? null;
  if (input.role !== "officer") unitId = null;
  if (unitId) {
    const unit = await prisma.responseUnit.findFirst({
      where: { id: unitId, tenantId, deletedAt: null, ...(stationId ? { stationId } : {}) },
      select: { id: true },
    });
    if (!unit) throw new AppError("NOT_FOUND", "Response unit not found at that station.", 404);
  }

  const phone = blankToUndefined(input.phone);
  try {
    const user = await prisma.user.create({
      data: {
        tenantId,
        roleKey: input.role,
        commandId,
        stationId,
        unitId,
        userRoles: {
          create: {
            roleKey: input.role,
            tenantId,
            commandId,
            stationId,
          },
        },
        email: input.email,
        fullName: input.fullName,
        phone: phone ? requireNigerianPhone(phone) : null,
        passwordHash: await hashPassword(input.password),
        status: "active",
      },
      select: publicSelect,
    });
    await recordAudit({
      tenantId,
      actorUserId: auth.userId,
      action: "user.created",
      entityType: "user",
      entityId: user.id,
      metadata: { role: input.role, email: user.email },
      ...meta,
    });
    return toUserDto(user);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      throw new AppError("EMAIL_IN_USE", "An account with that email already exists.", 409);
    }
    throw error;
  }
}

export async function setUserStatus(
  auth: AuthPrincipal,
  userId: string,
  status: "active" | "disabled",
  meta: RequestMeta,
) {
  if (userId === auth.userId) {
    throw new AppError("FORBIDDEN", "You cannot change your own status.", 403);
  }
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, tenantId: true, roleKey: true, stationId: true, commandId: true, deletedAt: true },
  });
  if (!user || user.deletedAt || !isRoleKey(user.roleKey)) throw new AppError("NOT_FOUND", "User not found.", 404);
  if (user.roleKey === "platform_admin") {
    throw new AppError("FORBIDDEN", "Platform administrator status cannot be changed here.", 403);
  }
  if (auth.role !== "platform_admin" && user.tenantId !== auth.tenantId) {
    throw new AppError("NOT_FOUND", "User not found.", 404);
  }
  if (auth.role === "station_admin" && user.stationId !== auth.stationId) {
    throw new AppError("NOT_FOUND", "User not found.", 404);
  }
  if (auth.role === "command_admin") {
    if (!auth.commandId) throw new AppError("COMMAND_REQUIRED", "This account is not assigned to a command area.", 403);
    const stationInCommand = user.stationId
      ? await prisma.policeStation.findFirst({
          where: { id: user.stationId, commandId: auth.commandId, deletedAt: null },
          select: { id: true },
        })
      : null;
    if (user.commandId !== auth.commandId && !stationInCommand) {
      throw new AppError("NOT_FOUND", "User not found.", 404);
    }
  }
  if (!canCreateRole(auth.role, user.roleKey)) {
    throw new AppError("FORBIDDEN", "You cannot change that account.", 403);
  }
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { status },
    select: publicSelect,
  });
  if (status === "disabled") await revokeAllSessions(user.id);
  await recordAudit({
    tenantId: user.tenantId,
    actorUserId: auth.userId,
    action: "user.status_changed",
    entityType: "user",
    entityId: user.id,
    metadata: { status },
    ...meta,
  });
  return toUserDto(updated);
}

export async function softDeleteUser(auth: AuthPrincipal, userId: string, meta: RequestMeta) {
  await setUserStatus(auth, userId, "disabled", meta);
  const updated = await prisma.user.update({
    where: { id: userId },
    data: { deletedAt: new Date() },
    select: publicSelect,
  });
  await prisma.userRole.updateMany({ where: { userId, deletedAt: null }, data: { deletedAt: new Date() } });
  await revokeAllSessions(userId);
  await recordAudit({
    tenantId: updated.tenantId,
    actorUserId: auth.userId,
    action: "user.deleted",
    entityType: "user",
    entityId: userId,
    ...meta,
  });
  return { deleted: true };
}

async function manageableUser(auth: AuthPrincipal, userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, tenantId: true, roleKey: true, stationId: true, commandId: true, deletedAt: true, status: true },
  });
  if (!user || user.deletedAt) throw new AppError("NOT_FOUND", "User not found.", 404);
  if (!isRoleKey(user.roleKey)) throw new AppError("NOT_FOUND", "User not found.", 404);
  if (auth.role !== "platform_admin" && user.tenantId !== auth.tenantId) throw new AppError("NOT_FOUND", "User not found.", 404);
  if (auth.role === "station_admin" && user.stationId !== auth.stationId) throw new AppError("NOT_FOUND", "User not found.", 404);
  if (auth.role === "command_admin" && user.commandId !== auth.commandId && user.stationId) {
    const station = await prisma.policeStation.findFirst({ where: { id: user.stationId, commandId: auth.commandId ?? "", deletedAt: null } });
    if (!station && user.commandId !== auth.commandId) throw new AppError("NOT_FOUND", "User not found.", 404);
  }
  return { ...user, roleKey: user.roleKey };
}

export async function assignOfficer(
  auth: AuthPrincipal,
  userId: string,
  input: { role?: RoleKey; commandId?: string | null; stationId?: string | null; unitId?: string | null },
  meta: RequestMeta,
) {
  const user = await manageableUser(auth, userId);
  if (!canCreateRole(auth.role, user.roleKey)) throw new AppError("FORBIDDEN", "You cannot change that account.", 403);
  const role = input.role ?? user.roleKey;
  if (!isRoleKey(role) || !canCreateRole(auth.role, role)) throw new AppError("FORBIDDEN", "You cannot assign that role.", 403);
  const tenantId = user.tenantId;
  if (!tenantId) throw new AppError("VALIDATION_ERROR", "This account is not in a command.", 400);
  if (input.commandId) {
    const command = await prisma.policeCommand.findFirst({ where: { id: input.commandId, tenantId } });
    if (!command) throw new AppError("NOT_FOUND", "Command area not found.", 404);
  }
  if (input.stationId) {
    const station = await prisma.policeStation.findFirst({ where: { id: input.stationId, tenantId, deletedAt: null } });
    if (!station) throw new AppError("NOT_FOUND", "Station not found.", 404);
  }
  if (input.unitId) {
    const unit = await prisma.responseUnit.findFirst({
      where: { id: input.unitId, tenantId, deletedAt: null, ...(input.stationId ? { stationId: input.stationId } : {}) },
    });
    if (!unit) throw new AppError("NOT_FOUND", "Response unit not found.", 404);
  }
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      roleKey: role,
      commandId: input.commandId === undefined ? undefined : input.commandId,
      stationId: input.stationId === undefined ? undefined : input.stationId,
      unitId: role === "officer" ? (input.unitId === undefined ? undefined : input.unitId) : null,
    },
    select: publicSelect,
  });
  await prisma.userRole.updateMany({
    where: { userId: user.id, deletedAt: null },
    data: { roleKey: role, commandId: updated.commandId, stationId: updated.stationId },
  });
  await recordAudit({
    tenantId,
    actorUserId: auth.userId,
    action: "user.assignment_changed",
    entityType: "user",
    entityId: user.id,
    metadata: { role, stationId: updated.stationId, unitId: updated.unitId, commandId: updated.commandId },
    ...meta,
  });
  return toUserDto(updated);
}

export async function issueCredentialReset(auth: AuthPrincipal, userId: string, meta: RequestMeta) {
  const user = await manageableUser(auth, userId);
  if (!canCreateRole(auth.role, user.roleKey)) throw new AppError("FORBIDDEN", "You cannot reset that account.", 403);
  const token = newToken();
  await prisma.passwordReset.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } });
  await prisma.passwordReset.create({
    data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 30 * 60 * 1000) },
  });
  await revokeAllSessions(user.id);
  await recordAudit({
    tenantId: user.tenantId,
    actorUserId: auth.userId,
    action: "user.password_reset_issued",
    entityType: "user",
    entityId: user.id,
    ...meta,
  });
  return {
    issued: true,
    delivery: "email_not_configured" as const,
    ...(getConfig().nodeEnv === "development" ? { resetToken: token } : {}),
  };
}

export async function officerActivity(auth: AuthPrincipal, userId: string) {
  const user = await manageableUser(auth, userId);
  const rows = await prisma.auditLog.findMany({
    where: {
      tenantId: user.tenantId ?? undefined,
      OR: [{ actorUserId: user.id }, { entityId: user.id }],
    },
    orderBy: { createdAt: "desc" },
    take: 30,
    select: { id: true, action: true, entityType: true, entityId: true, createdAt: true },
  });
  return { data: rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })) };
}
