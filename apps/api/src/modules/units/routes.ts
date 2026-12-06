import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { UNIT_STATUSES, createUnitSchema, unitLocationSchema, unitStatusSchema, updateUnitSchema } from "@resqlink/shared";
import { listQuerySchema } from "../../lib/list.js";
import { parseInput } from "../../lib/validate.js";
import { actor, authenticate, requestMeta, requirePermission } from "../auth/guard.js";
import { createUnit, listUnits, updateUnit, updateUnitLocation, updateUnitStatus } from "./service.js";

const listQuery = listQuerySchema.extend({
  status: z.enum(UNIT_STATUSES).optional(),
});

export async function registerUnitRoutes(app: FastifyInstance) {
  app.get("/api/v1/units", { preHandler: [authenticate, requirePermission("units:read")] }, async (request) => {
    const query = parseInput(listQuery, request.query);
    const data = await listUnits(actor(request), query);
    return { data };
  });

  app.post("/api/v1/units", { preHandler: [authenticate, requirePermission("units:manage")] }, async (request, reply) => {
    const body = parseInput(createUnitSchema, request.body);
    const data = await createUnit(actor(request), body, requestMeta(request));
    return reply.status(201).send({ data });
  });

  app.patch("/api/v1/units/:id", { preHandler: [authenticate, requirePermission("units:manage")] }, async (request) => {
    const params = parseInput(z.object({ id: z.string().uuid() }), request.params);
    const body = parseInput(updateUnitSchema, request.body);
    const data = await updateUnit(actor(request), params.id, body, requestMeta(request));
    return { data };
  });

  app.post("/api/v1/units/:id/location", { preHandler: [authenticate, requirePermission("units:update_location")] }, async (request) => {
    const params = parseInput(z.object({ id: z.string().uuid() }), request.params);
    const body = parseInput(unitLocationSchema, request.body);
    const data = await updateUnitLocation(actor(request), params.id, body, requestMeta(request));
    return { data };
  });

  app.patch("/api/v1/units/:id/status", { preHandler: [authenticate, requirePermission("units:manage")] }, async (request) => {
    const params = parseInput(z.object({ id: z.string().uuid() }), request.params);
    const body = parseInput(unitStatusSchema, request.body);
    const data = await updateUnitStatus(actor(request), params.id, body.status, requestMeta(request));
    return { data };
  });
}
