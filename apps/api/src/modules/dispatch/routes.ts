import type { FastifyInstance } from "fastify";
import { actor, authenticate, requirePermission } from "../auth/guard.js";
import { dispatchSummary } from "./service.js";

export async function registerDispatchRoutes(app: FastifyInstance) {
  app.get("/api/v1/dispatch/summary", { preHandler: [authenticate, requirePermission("incidents:read")] }, async (request) =>
    dispatchSummary(actor(request)),
  );
}
