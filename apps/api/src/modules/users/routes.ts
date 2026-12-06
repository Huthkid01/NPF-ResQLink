import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { createUserSchema, officerAssignmentSchema } from "@resqlink/shared";
import { listQuerySchema } from "../../lib/list.js";
import { parseInput } from "../../lib/validate.js";
import { actor, authenticate, requestMeta, requirePermission } from "../auth/guard.js";
import { assignOfficer, createUser, issueCredentialReset, listUsers, officerActivity, setUserStatus, softDeleteUser } from "./service.js";

const statusSchema = z.object({ status: z.enum(["active", "disabled"]) });

export async function registerUserRoutes(app: FastifyInstance) {
  app.get("/api/v1/users", { preHandler: [authenticate, requirePermission("users:read")] }, async (request) => {
    const query = parseInput(listQuerySchema, request.query);
    return listUsers(actor(request), query);
  });

  app.post("/api/v1/users", { preHandler: [authenticate, requirePermission("users:manage")] }, async (request) => {
    const body = parseInput(createUserSchema, request.body);
    const data = await createUser(actor(request), body, requestMeta(request));
    return { data };
  });

  app.post("/api/v1/users/:id/activate", { preHandler: [authenticate, requirePermission("users:manage")] }, async (request) => {
    const params = parseInput(z.object({ id: z.string().uuid() }), request.params);
    const data = await setUserStatus(actor(request), params.id, "active", requestMeta(request));
    return { data };
  });

  app.post("/api/v1/users/:id/deactivate", { preHandler: [authenticate, requirePermission("users:manage")] }, async (request) => {
    const params = parseInput(z.object({ id: z.string().uuid() }), request.params);
    const data = await setUserStatus(actor(request), params.id, "disabled", requestMeta(request));
    return { data };
  });

  app.delete("/api/v1/users/:id", { preHandler: [authenticate, requirePermission("users:manage")] }, async (request) => {
    const params = parseInput(z.object({ id: z.string().uuid() }), request.params);
    const data = await softDeleteUser(actor(request), params.id, requestMeta(request));
    return { data };
  });

  app.get("/api/v1/users/:id/activity", { preHandler: [authenticate, requirePermission("users:read")] }, async (request) => {
    const params = parseInput(z.object({ id: z.string().uuid() }), request.params);
    return officerActivity(actor(request), params.id);
  });

  app.patch("/api/v1/users/:id/assignment", { preHandler: [authenticate, requirePermission("users:manage")] }, async (request) => {
    const params = parseInput(z.object({ id: z.string().uuid() }), request.params);
    const body = parseInput(officerAssignmentSchema, request.body);
    const data = await assignOfficer(actor(request), params.id, body, requestMeta(request));
    return { data };
  });

  app.post("/api/v1/users/:id/reset-password", { preHandler: [authenticate, requirePermission("users:manage")] }, async (request) => {
    const params = parseInput(z.object({ id: z.string().uuid() }), request.params);
    const data = await issueCredentialReset(actor(request), params.id, requestMeta(request));
    return { data };
  });

  app.patch("/api/v1/users/:id/status", { preHandler: [authenticate, requirePermission("users:manage")] }, async (request) => {
    const params = parseInput(z.object({ id: z.string().uuid() }), request.params);
    const body = parseInput(statusSchema, request.body);
    const data = await setUserStatus(actor(request), params.id, body.status, requestMeta(request));
    return { data };
  });
}
