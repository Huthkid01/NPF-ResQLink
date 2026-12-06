import type { Tenant, User } from "@prisma/client";
import { isRoleKey, permissionsForRoles, type RoleKey } from "@resqlink/shared";
import { getConfig } from "../../config.js";
import { AppError } from "../../lib/errors.js";
import type { AuthPrincipal, RequestMeta } from "../../lib/principal.js";
import { hashPassword, verifyPassword } from "../../lib/password.js";
import { hashToken, newToken, signAccessToken } from "../../lib/tokens.js";
import { requireNigerianPhone } from "../../lib/phone.js";
import { prisma } from "../../plugins/prisma.js";
import { recordAudit } from "../audit/service.js";

type RoleAssignment = { roleKey: string; deletedAt: Date | null };

type SessionUser = Pick<
  User,
  "id" | "email" | "fullName" | "roleKey" | "tenantId" | "commandId" | "stationId" | "unitId" | "status" | "deletedAt"
> & {
  tenant: Pick<Tenant, "name" | "status"> | null;
  userRoles?: RoleAssignment[];
};

export type PublicUser = {
  id: string;
  email: string;
  fullName: string;
  role: RoleKey;
  roles: RoleKey[];
  tenantId: string | null;
  tenantName: string | null;
  commandId: string | null;
  stationId: string | null;
  unitId: string | null;
  permissions: ReturnType<typeof permissionsForRoles>;
};

const ROLE_RANK: RoleKey[] = [
  "platform_admin",
  "tenant_admin",
  "command_admin",
  "station_admin",
  "dispatcher",
  "auditor",
  "officer",
  "citizen",
];

export type IssuedSession = {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
  user: PublicUser;
};

let dummyHash: string | null = null;

async function equalizeMissingUser(password: string) {
  dummyHash ??= await hashPassword("timing-equalization-placeholder");
  await verifyPassword(dummyHash, password);
}

function assignedRoles(user: SessionUser): RoleKey[] {
  const fromRows = (user.userRoles ?? [])
    .filter((row) => row.deletedAt == null && isRoleKey(row.roleKey))
    .map((row) => row.roleKey as RoleKey);
  const unique: RoleKey[] = [];
  for (const role of fromRows) {
    if (!unique.includes(role)) unique.push(role);
  }
  if (unique.length > 0) return unique;
  if (!isRoleKey(user.roleKey)) {
    throw new AppError("ACCOUNT_MISCONFIGURED", "This account role is not recognized.", 403);
  }
  return [user.roleKey];
}

function primaryRole(roles: RoleKey[]): RoleKey {
  return [...roles].sort((left, right) => ROLE_RANK.indexOf(left) - ROLE_RANK.indexOf(right))[0] ?? roles[0]!;
}

function toPublicUser(user: SessionUser): PublicUser {
  const roles = assignedRoles(user);
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: primaryRole(roles),
    roles,
    tenantId: user.tenantId,
    tenantName: user.tenant?.name ?? null,
    commandId: user.commandId,
    stationId: user.stationId,
    unitId: user.unitId,
    permissions: permissionsForRoles(roles),
  };
}

async function issueSession(user: SessionUser, meta: RequestMeta): Promise<IssuedSession> {
  const config = getConfig();
  const publicUser = toPublicUser(user);
  const refreshToken = newToken();
  const expiresAt = new Date(Date.now() + config.refreshTtlSeconds * 1000);
  const session = await prisma.refreshSession.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(refreshToken),
      expiresAt,
      ip: meta.ip,
      userAgent: meta.userAgent,
    },
  });
  const accessToken = await signAccessToken(
    {
      sub: user.id,
      tid: user.tenantId,
      role: publicUser.role,
      sid: user.stationId,
      uid: user.unitId,
    },
    config.jwtAccessSecret,
    config.accessTtlSeconds,
  );
  return { accessToken, refreshToken, sessionId: session.id, user: publicUser };
}

function assertCanSignIn(user: SessionUser) {
  if (user.deletedAt || user.status !== "active") {
    throw new AppError("ACCOUNT_DISABLED", "This account is disabled.", 403);
  }
  if (user.tenant?.status === "suspended") {
    throw new AppError("TENANT_SUSPENDED", "This command is suspended.", 403);
  }
}

const userSelect = {
  id: true,
  email: true,
  fullName: true,
  roleKey: true,
  tenantId: true,
  commandId: true,
  stationId: true,
  unitId: true,
  status: true,
  deletedAt: true,
  passwordHash: true,
  tenant: { select: { name: true, status: true } },
  userRoles: { select: { roleKey: true, deletedAt: true } },
} as const;

export async function registerCitizen(
  input: { fullName: string; email: string; password: string; phone: string },
  meta: RequestMeta,
): Promise<IssuedSession> {
  const phone = requireNigerianPhone(input.phone);
  const passwordHash = await hashPassword(input.password);
  try {
    const user = await prisma.user.create({
      data: {
        email: input.email,
        passwordHash,
        fullName: input.fullName,
        phone,
        roleKey: "citizen",
        status: "active",
        userRoles: { create: { roleKey: "citizen" } },
      },
      select: userSelect,
    });
    await recordAudit({
      actorUserId: user.id,
      action: "auth.register",
      entityType: "user",
      entityId: user.id,
      metadata: { role: "citizen" },
      ...meta,
    });
    return issueSession(user, meta);
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError("EMAIL_IN_USE", "An account with that email already exists.", 409);
    }
    throw error;
  }
}

export async function login(email: string, password: string, meta: RequestMeta): Promise<IssuedSession> {
  const user = await prisma.user.findUnique({ where: { email }, select: userSelect });
  if (!user) {
    await equalizeMissingUser(password);
    throw new AppError("INVALID_CREDENTIALS", "Email or password is incorrect.", 401);
  }
  const matches = await verifyPassword(user.passwordHash, password);
  if (!matches) {
    throw new AppError("INVALID_CREDENTIALS", "Email or password is incorrect.", 401);
  }
  assertCanSignIn(user);
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await recordAudit({
    tenantId: user.tenantId,
    actorUserId: user.id,
    action: "auth.login",
    entityType: "user",
    entityId: user.id,
    ...meta,
  });
  return issueSession(user, meta);
}

export async function rotateRefreshToken(token: string, meta: RequestMeta): Promise<IssuedSession> {
  const existing = await prisma.refreshSession.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { select: userSelect } },
  });
  if (!existing) {
    throw new AppError("UNAUTHENTICATED", "Sign in is required.", 401);
  }
  if (existing.expiresAt.getTime() <= Date.now()) {
    throw new AppError("SESSION_EXPIRED", "Your session has expired. Sign in again.", 401);
  }
  assertCanSignIn(existing.user);
  const locked = await prisma.refreshSession.updateMany({
    where: { id: existing.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (refreshRotationOutcome(locked.count) === "reuse") {
    await prisma.refreshSession.updateMany({
      where: { userId: existing.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    throw new AppError("SESSION_REVOKED", "This session is no longer valid. Sign in again.", 401);
  }
  const issued = await issueSession(existing.user, meta);
  await prisma.refreshSession.update({
    where: { id: existing.id },
    data: { replacedById: issued.sessionId },
  });
  return issued;
}

export function refreshRotationOutcome(updatedRows: number): "issued" | "reuse" {
  return updatedRows === 1 ? "issued" : "reuse";
}

export async function revokeRefreshToken(token: string | undefined, meta: RequestMeta): Promise<void> {
  if (!token) return;
  const existing = await prisma.refreshSession.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!existing || existing.revokedAt) return;
  await prisma.refreshSession.update({
    where: { id: existing.id },
    data: { revokedAt: new Date() },
  });
  await recordAudit({
    actorUserId: existing.userId,
    action: "auth.logout",
    entityType: "user",
    entityId: existing.userId,
    ...meta,
  });
}

export async function principalFromUserId(userId: string): Promise<AuthPrincipal> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: userSelect });
  if (!user) throw new AppError("UNAUTHENTICATED", "Sign in is required.", 401);
  assertCanSignIn(user);
  const publicUser = toPublicUser(user);
  return {
    userId: publicUser.id,
    email: publicUser.email,
    fullName: publicUser.fullName,
    tenantId: publicUser.tenantId,
    tenantName: publicUser.tenantName,
    role: publicUser.role,
    roles: publicUser.roles,
    commandId: publicUser.commandId,
    stationId: publicUser.stationId,
    unitId: publicUser.unitId,
    permissions: publicUser.permissions,
  };
}

export async function revokeAllSessions(userId: string): Promise<number> {
  const result = await prisma.refreshSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count;
}

export async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
  meta: RequestMeta,
): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: userSelect });
  if (!user || user.deletedAt) throw new AppError("UNAUTHENTICATED", "Sign in is required.", 401);
  const matches = await verifyPassword(user.passwordHash, currentPassword);
  if (!matches) throw new AppError("INVALID_CREDENTIALS", "Current password is incorrect.", 401);
  await prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(newPassword) } });
  await revokeAllSessions(userId);
  await recordAudit({
    tenantId: user.tenantId,
    actorUserId: userId,
    action: "auth.password_changed",
    entityType: "user",
    entityId: userId,
    ...meta,
  });
}

export async function requestPasswordReset(email: string, meta: RequestMeta) {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, status: true, deletedAt: true, tenantId: true },
  });
  const response: { accepted: true; delivery: "email_not_configured"; resetToken?: string } = {
    accepted: true,
    delivery: "email_not_configured",
  };
  if (!user || user.deletedAt || user.status !== "active") return response;
  const token = newToken();
  await prisma.passwordReset.updateMany({
    where: { userId: user.id, usedAt: null },
    data: { usedAt: new Date() },
  });
  await prisma.passwordReset.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    },
  });
  await recordAudit({
    tenantId: user.tenantId,
    actorUserId: user.id,
    action: "auth.password_reset_requested",
    entityType: "user",
    entityId: user.id,
    ...meta,
  });
  if (getConfig().nodeEnv === "development") response.resetToken = token;
  return response;
}

export async function completePasswordReset(token: string, newPassword: string, meta: RequestMeta): Promise<void> {
  const row = await prisma.passwordReset.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { select: { id: true, tenantId: true, status: true, deletedAt: true } } },
  });
  if (!row || row.usedAt || row.expiresAt.getTime() <= Date.now() || row.user.deletedAt || row.user.status !== "active") {
    throw new AppError("RESET_INVALID", "This reset link is invalid or has expired.", 400);
  }
  await prisma.$transaction([
    prisma.user.update({ where: { id: row.userId }, data: { passwordHash: await hashPassword(newPassword) } }),
    prisma.passwordReset.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
    prisma.refreshSession.updateMany({ where: { userId: row.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
  ]);
  await recordAudit({
    tenantId: row.user.tenantId,
    actorUserId: row.userId,
    action: "auth.password_reset_completed",
    entityType: "user",
    entityId: row.userId,
    ...meta,
  });
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}
