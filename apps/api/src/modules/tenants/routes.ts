import type { FastifyInstance } from "fastify";
import { createTenantSchema } from "@resqlink/shared";
import { parseInput } from "../../lib/validate.js";
import { actor, authenticate, requestMeta, requirePermission, requirePlatformAdmin } from "../auth/guard.js";
import { createTenant, listTenants } from "./service.js";

export async function registerTenantRoutes(app: FastifyInstance) {
  app.get("/api/v1/tenants", { preHandler: [authenticate, requirePlatformAdmin(), requirePermission("tenants:read")] }, async () => {
    return { data: await listTenants() };
  });

  app.post("/api/v1/tenants", { preHandler: [authenticate, requirePlatformAdmin(), requirePermission("tenants:manage")] }, async (request) => {
    const body = parseInput(createTenantSchema, request.body);
    const data = await createTenant(actor(request), body, requestMeta(request));
    return { data };
  });
}
