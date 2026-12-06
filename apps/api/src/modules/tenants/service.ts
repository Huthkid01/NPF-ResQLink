import { getConfig } from "../../config.js";
import { AppError } from "../../lib/errors.js";
import type { AuthPrincipal, RequestMeta } from "../../lib/principal.js";
import { resolveTenantId } from "../../lib/tenant.js";
import { blankToUndefined } from "../../lib/validate.js";
import { prisma } from "../../plugins/prisma.js";
import { recordAudit } from "../audit/service.js";

export async function listTenants() {
  const rows = await prisma.tenant.findMany({
    include: {
      settings: true,
      _count: { select: { users: true, stations: true, incidents: true, units: true } },
    },
    orderBy: { name: "asc" },
  });
  return rows.map((tenant) => ({
    id: tenant.id,
    slug: tenant.slug,
    name: tenant.name,
    status: tenant.status,
    region: tenant.region,
    createdAt: tenant.createdAt.toISOString(),
    settings: tenant.settings
      ? {
          simulationMode: tenant.settings.simulationMode,
          sosEnabled: tenant.settings.sosEnabled,
          escalationMinutes: tenant.settings.escalationMinutes,
          mapCenterLat: tenant.settings.mapCenterLat,
          mapCenterLng: tenant.settings.mapCenterLng,
          supportPhone: tenant.settings.supportPhone,
          brandingName: tenant.settings.brandingName,
          contractStatus: tenant.settings.contractStatus,
          contractReference: tenant.settings.contractReference,
          contractStartsOn: tenant.settings.contractStartsOn?.toISOString().slice(0, 10) ?? null,
          contractEndsOn: tenant.settings.contractEndsOn?.toISOString().slice(0, 10) ?? null,
        }
      : null,
    counts: tenant._count,
  }));
}

export async function createTenant(
  auth: AuthPrincipal,
  input: { name: string; slug: string; region: string; brandingName?: string },
  meta: RequestMeta,
) {
  const brandingName = blankToUndefined(input.brandingName) ?? input.name;
  try {
    const tenant = await prisma.tenant.create({
      data: {
        name: input.name,
        slug: input.slug,
        region: input.region,
        status: "trial",
        settings: {
          create: {
            simulationMode: true,
            sosEnabled: true,
            brandingName,
            escalationMinutes: 5,
          },
        },
        commands: {
          create: {
            name: `${input.name} Headquarters`,
            code: "HQ",
            type: "state",
          },
        },
      },
      include: { settings: true, commands: true },
    });
    await recordAudit({
      tenantId: tenant.id,
      actorUserId: auth.userId,
      action: "tenant.created",
      entityType: "tenant",
      entityId: tenant.id,
      metadata: { slug: tenant.slug, simulationMode: true, platformSimulation: getConfig().simulationMode },
      ...meta,
    });
    return {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      region: tenant.region,
      status: tenant.status,
      simulationMode: true,
      command: tenant.commands[0] ? { id: tenant.commands[0].id, name: tenant.commands[0].name, code: tenant.commands[0].code } : null,
    };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      throw new AppError("SLUG_IN_USE", "That command slug is already in use.", 409);
    }
    throw error;
  }
}

export function tenantFilter(auth: AuthPrincipal, requested?: string) {
  return resolveTenantId(auth, requested);
}
