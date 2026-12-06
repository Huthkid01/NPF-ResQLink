import type { FastifyInstance } from "fastify";
import { createStationSchema, updateStationSchema } from "@resqlink/shared";
import { z } from "zod";
import { listQuerySchema } from "../../lib/list.js";
import { parseInput } from "../../lib/validate.js";
import { actor, authenticate, requestMeta, requirePermission } from "../auth/guard.js";
import { createStation, getStation, listCommands, listStations, setStationStatus, updateStation } from "./service.js";

export async function registerStationRoutes(app: FastifyInstance) {
  app.get("/api/v1/commands", { preHandler: [authenticate, requirePermission("commands:read")] }, async (request) => {
    const query = parseInput(listQuerySchema, request.query);
    return { data: await listCommands(actor(request), query) };
  });

  app.get("/api/v1/stations", { preHandler: [authenticate, requirePermission("stations:read")] }, async (request) => {
    const query = parseInput(listQuerySchema, request.query);
    const data = await listStations(actor(request), query);
    return { data, meta: { total: data.length, limit: query.limit, offset: query.offset, simulationMode: true } };
  });

  app.get("/api/v1/stations/:id", { preHandler: [authenticate, requirePermission("stations:read")] }, async (request) => {
    const params = parseInput(z.object({ id: z.string().uuid() }), request.params);
    return getStation(actor(request), params.id);
  });

  app.patch("/api/v1/stations/:id", { preHandler: [authenticate, requirePermission("stations:manage")] }, async (request) => {
    const params = parseInput(z.object({ id: z.string().uuid() }), request.params);
    const body = parseInput(updateStationSchema, request.body);
    const data = await updateStation(actor(request), params.id, body, requestMeta(request));
    return { data };
  });

  app.post("/api/v1/stations/:id/activate", { preHandler: [authenticate, requirePermission("stations:manage")] }, async (request) => {
    const params = parseInput(z.object({ id: z.string().uuid() }), request.params);
    const data = await setStationStatus(actor(request), params.id, "active", requestMeta(request));
    return { data };
  });

  app.post("/api/v1/stations/:id/deactivate", { preHandler: [authenticate, requirePermission("stations:manage")] }, async (request) => {
    const params = parseInput(z.object({ id: z.string().uuid() }), request.params);
    const data = await setStationStatus(actor(request), params.id, "inactive", requestMeta(request));
    return { data };
  });

  app.post("/api/v1/stations", { preHandler: [authenticate, requirePermission("stations:manage")] }, async (request, reply) => {
    const body = parseInput(createStationSchema, request.body);
    const data = await createStation(actor(request), body, requestMeta(request));
    return reply.status(201).send({ data });
  });
}
