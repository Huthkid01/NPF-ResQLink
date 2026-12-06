import type { FastifyRequest } from "fastify";
import { isRoleKey, type Permission } from "@resqlink/shared";
import { getConfig } from "../../config.js";
import { AppError } from "../../lib/errors.js";
import type { AuthPrincipal, RequestMeta } from "../../lib/principal.js";
import { bindTenantContext } from "../../lib/tenant.js";
import { verifyAccessToken } from "../../lib/tokens.js";
import { principalFromUserId } from "./service.js";

function requestedTenantId(request: FastifyRequest): string | undefined {
  const query = request.query as { tenantId?: unknown } | undefined;
  const params = request.params as { tenantId?: unknown } | undefined;
  const body = request.body as { tenantId?: unknown } | undefined;
  const candidates = [query?.tenantId, params?.tenantId, body?.tenantId];
  const value = candidates.find((item) => typeof item === "string");
  return typeof value === "string" ? value : undefined;
}

export async function authenticate(request: FastifyRequest): Promise<void> {
  const header = request.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    throw new AppError("UNAUTHENTICATED", "Sign in is required.", 401);
  }
  try {
    const claims = await verifyAccessToken(header.slice("Bearer ".length), getConfig().jwtAccessSecret);
    if (!isRoleKey(claims.role)) throw new Error("invalid role");
    request.auth = await principalFromUserId(claims.sub);
    request.tenantId = bindTenantContext(request.auth, requestedTenantId(request));
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("UNAUTHENTICATED", "Sign in is required.", 401);
  }
}

function allows(auth: AuthPrincipal | undefined, permission: Permission): boolean {
  return Boolean(auth?.permissions.includes(permission));
}

export function requirePlatformAdmin() {
  return async (request: FastifyRequest): Promise<void> => {
    if (request.auth?.role !== "platform_admin") {
      throw new AppError("FORBIDDEN", "Platform controls are limited to the SaaS Super Admin.", 403);
    }
  };
}

export function requirePermission(permission: Permission) {
  return async (request: FastifyRequest): Promise<void> => {
    if (!allows(request.auth, permission)) {
      throw new AppError("FORBIDDEN", "You do not have access to this action.", 403);
    }
  };
}

export function requireAnyPermission(permissions: Permission[]) {
  return async (request: FastifyRequest): Promise<void> => {
    const auth = request.auth;
    if (!auth || !permissions.some((permission) => allows(auth, permission))) {
      throw new AppError("FORBIDDEN", "You do not have access to this action.", 403);
    }
  };
}

export function actor(request: FastifyRequest): AuthPrincipal {
  if (!request.auth) throw new AppError("UNAUTHENTICATED", "Sign in is required.", 401);
  return request.auth;
}

export function requestMeta(request: FastifyRequest): RequestMeta {
  const forwarded = request.headers["x-forwarded-for"];
  const fromHeader = typeof forwarded === "string" ? forwarded.split(",")[0]?.trim() : undefined;
  const userAgent = request.headers["user-agent"];
  return {
    ip: fromHeader || request.ip || null,
    userAgent: typeof userAgent === "string" ? userAgent.slice(0, 300) : null,
  };
}
