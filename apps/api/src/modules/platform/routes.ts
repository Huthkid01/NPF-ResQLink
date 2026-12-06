import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  createCommandSchema,
  createUserSchema,
  platformConfigSchema,
  tenantContractSchema,
  tenantFeaturesSchema,
  updateTenantSchema,
} from "@resqlink/shared";
import { parseInput } from "../../lib/validate.js";
import { actor, authenticate, requestMeta, requirePlatformAdmin } from "../auth/guard.js";
import {
  assignTenantAdministrator,
  contractRegister,
  createCommand,
  getPlatformConfiguration,
  listPlatformCommands,
  lookupIncident,
  lookupUser,
  notificationMonitor,
  platformHealth,
  platformOverview,
  roleCatalog,
  setTenantAccess,
  tenantUsage,
  updateCommand,
  updatePlatformConfiguration,
  updateTenantContract,
  updateTenantFeatures,
  updateTenantProfile,
} from "./service.js";

const idParams = z.object({ id: z.string().uuid() });
const platform = [authenticate, requirePlatformAdmin()];

export async function registerPlatformRoutes(app: FastifyInstance) {
  app.get("/api/v1/platform/overview", { preHandler: platform }, async () => platformOverview());

  app.get("/api/v1/platform/tenants/:id", { preHandler: platform }, async (request) => {
    const params = parseInput(idParams, request.params);
    return tenantUsage(actor(request), params.id, requestMeta(request));
  });

  app.patch("/api/v1/platform/tenants/:id", { preHandler: platform }, async (request) => {
    const params = parseInput(idParams, request.params);
    const body = parseInput(updateTenantSchema, request.body);
    return updateTenantProfile(actor(request), params.id, body, requestMeta(request));
  });

  app.patch("/api/v1/platform/tenants/:id/features", { preHandler: platform }, async (request) => {
    const params = parseInput(idParams, request.params);
    const body = parseInput(tenantFeaturesSchema, request.body);
    return updateTenantFeatures(actor(request), params.id, body, requestMeta(request));
  });

  app.patch("/api/v1/platform/tenants/:id/contract", { preHandler: platform }, async (request) => {
    const params = parseInput(idParams, request.params);
    const body = parseInput(tenantContractSchema, request.body);
    return updateTenantContract(actor(request), params.id, body, requestMeta(request));
  });

  app.post("/api/v1/platform/tenants/:id/suspend", { preHandler: platform }, async (request) => {
    const params = parseInput(idParams, request.params);
    return setTenantAccess(actor(request), params.id, "suspended", requestMeta(request));
  });

  app.post("/api/v1/platform/tenants/:id/activate", { preHandler: platform }, async (request) => {
    const params = parseInput(idParams, request.params);
    return setTenantAccess(actor(request), params.id, "active", requestMeta(request));
  });

  app.post("/api/v1/platform/tenants/:id/administrators", { preHandler: platform }, async (request) => {
    const params = parseInput(idParams, request.params);
    const body = parseInput(createUserSchema.pick({ fullName: true, email: true, password: true, phone: true }), request.body);
    return assignTenantAdministrator(actor(request), params.id, body, requestMeta(request));
  });

  app.get("/api/v1/platform/commands", { preHandler: platform }, async () => listPlatformCommands());

  app.post("/api/v1/platform/commands", { preHandler: platform }, async (request, reply) => {
    const body = parseInput(createCommandSchema, request.body);
    const result = await createCommand(actor(request), { ...body, parentId: body.parentId || undefined }, requestMeta(request));
    return reply.status(201).send(result);
  });

  app.patch("/api/v1/platform/commands/:id", { preHandler: platform }, async (request) => {
    const params = parseInput(idParams, request.params);
    const body = parseInput(createCommandSchema.pick({ name: true, code: true, type: true }).partial(), request.body);
    return updateCommand(actor(request), params.id, body, requestMeta(request));
  });

  app.get("/api/v1/platform/roles", { preHandler: platform }, async () => roleCatalog());
  app.get("/api/v1/platform/contracts", { preHandler: platform }, async () => contractRegister());
  app.get("/api/v1/platform/configuration", { preHandler: platform }, async () => getPlatformConfiguration());

  app.patch("/api/v1/platform/configuration", { preHandler: platform }, async (request) => {
    const body = parseInput(platformConfigSchema, request.body);
    return updatePlatformConfiguration(actor(request), body, requestMeta(request));
  });

  app.get("/api/v1/platform/notifications", { preHandler: platform }, async () => notificationMonitor());
  app.get("/api/v1/platform/health", { preHandler: platform }, async () => platformHealth());

  app.get("/api/v1/platform/support/incident", { preHandler: platform }, async (request) => {
    const query = parseInput(z.object({ reference: z.string().trim().min(4).max(20) }), request.query);
    return lookupIncident(actor(request), query.reference, requestMeta(request));
  });

  app.get("/api/v1/platform/support/user", { preHandler: platform }, async (request) => {
    const query = parseInput(z.object({ email: z.string().trim().email() }), request.query);
    return lookupUser(actor(request), query.email, requestMeta(request));
  });
}
