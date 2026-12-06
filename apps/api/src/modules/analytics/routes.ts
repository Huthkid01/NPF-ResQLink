import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { parseInput } from "../../lib/validate.js";
import { actor, authenticate, requestMeta, requirePermission } from "../auth/guard.js";
import { operationalCsv, operationalReport } from "./service.js";

const reportQuery = z.object({
  tenantId: z.string().uuid().optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export async function registerAnalyticsRoutes(app: FastifyInstance) {
  app.get("/api/v1/analytics/operations", { preHandler: [authenticate, requirePermission("analytics:read")] }, async (request) => {
    const query = parseInput(reportQuery, request.query);
    return operationalReport(actor(request), query);
  });

  app.get("/api/v1/analytics/operations.csv", { preHandler: [authenticate, requirePermission("incidents:export")] }, async (request, reply) => {
    const query = parseInput(reportQuery, request.query);
    const csv = await operationalCsv(actor(request), query, requestMeta(request));
    return reply
      .header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", "attachment; filename=\"resqlink-operations.csv\"")
      .send(csv);
  });
}
