import { AppError } from "./errors.js";
import type { AuthPrincipal } from "./principal.js";

export function requireTenantId(auth: AuthPrincipal): string {
  if (!auth.tenantId) {
    throw new AppError("TENANT_REQUIRED", "This account is not assigned to a command.", 403);
  }
  return auth.tenantId;
}

/**
 * Resolves the tenant scope for a staff query.
 * The requested id is never trusted for a tenant-bound user.
 * Platform administrators may narrow a query with an explicit tenant id.
 */
export function resolveTenantId(auth: AuthPrincipal, requested?: string | null): string | undefined {
  if (auth.role === "platform_admin") {
    return requested || undefined;
  }
  const tenantId = requireTenantId(auth);
  if (requested && requested !== tenantId) {
    throw new AppError("TENANT_FORBIDDEN", "You cannot access another command.", 403);
  }
  return tenantId;
}

export function assertSameTenant(auth: AuthPrincipal, resourceTenantId: string): void {
  if (auth.role === "platform_admin") return;
  if (!auth.tenantId || auth.tenantId !== resourceTenantId) {
    throw new AppError("TENANT_FORBIDDEN", "You cannot access another command.", 403);
  }
}

/** Tenant predicate for stations, users, units, and reports. Platform admins may narrow it. */
export function tenantScope(auth: AuthPrincipal, requested?: string | null): { tenantId: string } | Record<string, never> {
  const tenantId = resolveTenantId(auth, requested);
  if (auth.role === "platform_admin") return tenantId ? { tenantId } : {};
  if (!tenantId) {
    throw new AppError("TENANT_REQUIRED", "This account is not assigned to a command.", 403);
  }
  return { tenantId };
}

export function commandScope(auth: AuthPrincipal): { commandId: string } | Record<string, never> {
  if (auth.role !== "command_admin") return {};
  if (!auth.commandId) {
    throw new AppError("COMMAND_REQUIRED", "This account is not assigned to a command area.", 403);
  }
  return { commandId: auth.commandId };
}

/**
 * Reads an explicit tenant id from the query, route, or JSON body and rejects a mismatch
 * for every account that belongs to a tenant.
 */
export function bindTenantContext(auth: AuthPrincipal, requested?: string | null): string | null {
  if (auth.role === "platform_admin") return requested ?? null;
  if (auth.role === "citizen") {
    if (requested) {
      throw new AppError("TENANT_FORBIDDEN", "You cannot access another command.", 403);
    }
    return null;
  }
  const tenantId = requireTenantId(auth);
  if (requested && requested !== tenantId) {
    throw new AppError("TENANT_FORBIDDEN", "You cannot access another command.", 403);
  }
  return tenantId;
}
