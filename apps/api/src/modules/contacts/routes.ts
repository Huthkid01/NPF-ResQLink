import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { emergencyContactSchema } from "@resqlink/shared";
import { AppError } from "../../lib/errors.js";
import { requireNigerianPhone } from "../../lib/phone.js";
import { parseInput } from "../../lib/validate.js";
import { prisma } from "../../plugins/prisma.js";
import { actor, authenticate, requirePermission } from "../auth/guard.js";

export async function registerContactRoutes(app: FastifyInstance) {
  app.get("/api/v1/emergency-contacts", { preHandler: [authenticate, requirePermission("contacts:manage_own")] }, async (request) => {
    const auth = actor(request);
    const rows = await prisma.emergencyContact.findMany({
      where: { userId: auth.userId, deletedAt: null },
      orderBy: { createdAt: "desc" },
      take: 10,
    });
    return {
      data: rows.map((row) => ({
        id: row.id,
        name: row.name,
        phone: row.phone,
        relationship: row.relationship,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  });

  app.post("/api/v1/emergency-contacts", { preHandler: [authenticate, requirePermission("contacts:manage_own")] }, async (request, reply) => {
    const auth = actor(request);
    const body = parseInput(emergencyContactSchema, request.body);
    const count = await prisma.emergencyContact.count({ where: { userId: auth.userId, deletedAt: null } });
    if (count >= 5) {
      throw new AppError("CONTACT_LIMIT", "You can save up to 5 emergency contacts.", 409);
    }
    const row = await prisma.emergencyContact.create({
      data: {
        userId: auth.userId,
        tenantId: auth.tenantId,
        name: body.name,
        phone: requireNigerianPhone(body.phone),
        relationship: body.relationship,
      },
    });
    return reply.status(201).send({
      data: {
        id: row.id,
        name: row.name,
        phone: row.phone,
        relationship: row.relationship,
        createdAt: row.createdAt.toISOString(),
      },
    });
  });

  app.delete("/api/v1/emergency-contacts/:id", { preHandler: [authenticate, requirePermission("contacts:manage_own")] }, async (request) => {
    const auth = actor(request);
    const params = parseInput(z.object({ id: z.string().uuid() }), request.params);
    const result = await prisma.emergencyContact.updateMany({
      where: { id: params.id, userId: auth.userId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    if (result.count === 0) throw new AppError("NOT_FOUND", "Contact not found.", 404);
    return { data: { deleted: true } };
  });
}
