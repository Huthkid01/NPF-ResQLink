import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  INCIDENT_CATEGORIES,
  INCIDENT_STATUSES,
  assignStationSchema,
  assignUnitSchema,
  incidentNoteSchema,
  coordinateSchema,
  cancelTrackedSchema,
  sosSchema,
  statusChangeSchema,
} from "@resqlink/shared";
import { getConfig } from "../../config.js";
import { pageNumber, parseInput } from "../../lib/validate.js";
import { actor, authenticate, requestMeta, requireAnyPermission, requirePermission } from "../auth/guard.js";
import { acknowledgeAssignment, addIncidentNote, assignStation, assignUnit, reassignUnit, recommendUnits, requestBackupUnit } from "../dispatch/service.js";
import { toIncidentDto } from "./presenter.js";
import {
  addOwnLocation,
  addTrackedLocation,
  cancelTrackedIncident,
  changeIncidentStatus,
  createSos,
  exportIncidents,
  getIncident,
  listIncidents,
  trackByToken,
} from "./service.js";

const listQuery = z.object({
  limit: pageNumber(50, 1, 100),
  offset: pageNumber(0, 0, 10_000),
  tenantId: z.string().uuid().optional(),
  status: z.enum(INCIDENT_STATUSES).optional(),
  category: z.enum(INCIDENT_CATEGORIES).optional(),
  severity: z.enum(["critical", "high", "medium", "low"]).optional(),
  q: z.string().trim().max(80).optional(),
  sort: z.enum(["createdAt", "status", "severity", "category", "reference"]).optional(),
  order: z.enum(["asc", "desc"]).optional(),
});

const idParams = z.object({ id: z.string().uuid() });
const tokenParams = z.object({ token: z.string().min(20).max(200) });

export async function registerIncidentRoutes(app: FastifyInstance) {
  app.post("/api/v1/incidents/sos", { config: { rateLimit: { max: 8, timeWindow: "1 minute" } } }, async (request, reply) => {
    if (request.headers.authorization) {
      await authenticate(request);
    }
    const body = parseInput(sosSchema, request.body);
    const data = await createSos({
      auth: request.auth ?? null,
      category: body.category,
      description: body.description || undefined,
      phone: body.phone,
      latitude: body.latitude,
      longitude: body.longitude,
      accuracyMeters: body.accuracyMeters,
      addressText: body.addressText || undefined,
      severity: body.severity,
      discreet: body.discreet,
      clientRequestId: body.clientRequestId,
      recordedAt: body.recordedAt,
      meta: requestMeta(request),
    });
    return reply.status(201).send({ data, meta: { simulationMode: getConfig().simulationMode } });
  });

  app.get(
    "/api/v1/incidents",
    { preHandler: [authenticate, requireAnyPermission(["incidents:read", "incidents:read_own"])] },
    async (request) => listIncidents(actor(request), parseInput(listQuery, request.query)),
  );

  app.get(
    "/api/v1/incidents/export",
    { preHandler: [authenticate, requirePermission("incidents:export")] },
    async (request, reply) => {
      const query = parseInput(z.object({ tenantId: z.string().uuid().optional() }), request.query);
      const csv = await exportIncidents(actor(request), query.tenantId);
      return reply
        .header("content-type", "text/csv; charset=utf-8")
        .header("content-disposition", "attachment; filename=\"incidents.csv\"")
        .send(csv);
    },
  );

  app.get("/api/v1/incidents/track/:token", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (request) => {
    const params = parseInput(tokenParams, request.params);
    return trackByToken(params.token);
  });

  app.post(
    "/api/v1/incidents/track/:token/location",
    { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } },
    async (request) => {
      const params = parseInput(tokenParams, request.params);
      const body = parseInput(coordinateSchema, request.body);
      return addTrackedLocation(params.token, body);
    },
  );

  app.post(
    "/api/v1/incidents/track/:token/cancel",
    { config: { rateLimit: { max: 8, timeWindow: "1 minute" } } },
    async (request) => {
      const params = parseInput(tokenParams, request.params);
      const body = parseInput(cancelTrackedSchema, request.body);
      return cancelTrackedIncident(params.token, body, requestMeta(request));
    },
  );

  app.get(
    "/api/v1/incidents/:id",
    { preHandler: [authenticate, requireAnyPermission(["incidents:read", "incidents:read_own"])] },
    async (request) => getIncident(actor(request), parseInput(idParams, request.params).id),
  );

  app.post(
    "/api/v1/incidents/:id/status",
    { preHandler: [authenticate, requireAnyPermission(["incidents:update_status", "incidents:cancel_own"])] },
    async (request) => {
      const params = parseInput(idParams, request.params);
      const body = parseInput(statusChangeSchema, request.body);
      return changeIncidentStatus(actor(request), params.id, body.status, body.note || undefined, requestMeta(request));
    },
  );

  app.post(
    "/api/v1/incidents/:id/assign",
    { preHandler: [authenticate, requirePermission("incidents:assign")] },
    async (request) => {
      const params = parseInput(idParams, request.params);
      const body = parseInput(assignUnitSchema, request.body);
      const incident = await assignUnit(actor(request), params.id, body.unitId, requestMeta(request));
      return { data: toIncidentDto(incident, true), meta: { simulationMode: getConfig().simulationMode } };
    },
  );

  app.get(
    "/api/v1/incidents/:id/recommendations",
    { preHandler: [authenticate, requirePermission("incidents:assign")] },
    async (request) => {
      const params = parseInput(idParams, request.params);
      const query = parseInput(z.object({ mode: z.enum(["primary", "backup"]).default("primary") }), request.query);
      return recommendUnits(actor(request), params.id, query.mode ?? "primary");
    },
  );

  app.post(
    "/api/v1/incidents/:id/reassign",
    { preHandler: [authenticate, requirePermission("incidents:assign")] },
    async (request) => {
      const params = parseInput(idParams, request.params);
      const body = parseInput(assignUnitSchema, request.body);
      return reassignUnit(actor(request), params.id, body.unitId, requestMeta(request));
    },
  );

  app.post(
    "/api/v1/incidents/:id/backup",
    { preHandler: [authenticate, requirePermission("incidents:assign")] },
    async (request) => {
      const params = parseInput(idParams, request.params);
      const body = parseInput(assignUnitSchema, request.body);
      return requestBackupUnit(actor(request), params.id, body.unitId, requestMeta(request));
    },
  );

  app.post(
    "/api/v1/incidents/:id/assignments/:assignmentId/acknowledge",
    { preHandler: [authenticate, requireAnyPermission(["incidents:update_status", "incidents:assign"])] },
    async (request) => {
      const params = parseInput(z.object({ id: z.string().uuid(), assignmentId: z.string().uuid() }), request.params);
      return acknowledgeAssignment(actor(request), params.id, params.assignmentId, requestMeta(request));
    },
  );

  app.post(
    "/api/v1/incidents/:id/station",
    { preHandler: [authenticate, requirePermission("incidents:assign")] },
    async (request) => {
      const params = parseInput(idParams, request.params);
      const body = parseInput(assignStationSchema, request.body);
      return assignStation(actor(request), params.id, body.stationId, requestMeta(request));
    },
  );

  app.post(
    "/api/v1/incidents/:id/notes",
    { preHandler: [authenticate, requirePermission("incidents:update_status")] },
    async (request) => {
      const params = parseInput(idParams, request.params);
      const body = parseInput(incidentNoteSchema, request.body);
      return addIncidentNote(actor(request), params.id, body.body, requestMeta(request));
    },
  );

  app.post(
    "/api/v1/incidents/:id/location",
    { preHandler: [authenticate, requirePermission("incidents:update_own_location")] },
    async (request) => {
      const params = parseInput(idParams, request.params);
      const body = parseInput(coordinateSchema, request.body);
      return addOwnLocation(actor(request), params.id, body);
    },
  );
}
