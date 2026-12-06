import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { containsTerm, listQuerySchema } from "../../lib/list.js";
import { parseInput } from "../../lib/validate.js";
import { prisma } from "../../plugins/prisma.js";
import { tenantScope } from "../../lib/tenant.js";
import { actor, authenticate, requirePermission } from "../auth/guard.js";

const querySchema = listQuerySchema.extend({
  sort: z.enum(["createdAt", "action"]).optional(),
});

export async function registerAuditRoutes(app: FastifyInstance) {
  app.get("/api/v1/audit", { preHandler: [authenticate, requirePermission("audit:read")] }, async (request) => {
    const query = parseInput(querySchema, request.query);
    const term = containsTerm(query.q);
    const where = {
      ...tenantScope(actor(request), query.tenantId),
      ...(term
        ? {
            OR: [
              { action: { contains: term, mode: "insensitive" as const } },
              { entityType: { contains: term, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        orderBy: query.sort === "action" ? { action: query.order === "asc" ? "asc" : "desc" } : { createdAt: query.order === "asc" ? "asc" : "desc" },
        take: query.limit,
        skip: query.offset,
        include: { actor: { select: { id: true, fullName: true, email: true } } },
      }),
    ]);
    return {
      data: rows.map((row) => ({
        id: row.id,
        tenantId: row.tenantId,
        action: row.action,
        entityType: row.entityType,
        entityId: row.entityId,
        metadata: row.metadata,
        ip: row.ip,
        createdAt: row.createdAt.toISOString(),
        actor: row.actor ? { id: row.actor.id, fullName: row.actor.fullName, email: row.actor.email } : null,
      })),
      meta: { total, limit: query.limit, offset: query.offset },
    };
  });
}
