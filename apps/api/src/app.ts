import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import websocket from "@fastify/websocket";
import Fastify from "fastify";
import { getConfig } from "./config.js";
import { openApiDocument } from "./docs/openapi.js";
import { sendError } from "./plugins/errors.js";
import { registerAuditRoutes } from "./modules/audit/routes.js";
import { registerAnalyticsRoutes } from "./modules/analytics/routes.js";
import { registerAuthRoutes } from "./modules/auth/routes.js";
import { registerContactRoutes } from "./modules/contacts/routes.js";
import { registerDispatchRoutes } from "./modules/dispatch/routes.js";
import { registerIncidentRoutes } from "./modules/incidents/routes.js";
import { registerNotificationRoutes } from "./modules/notifications/routes.js";
import { registerStationRoutes } from "./modules/stations/routes.js";
import { registerSystemRoutes, systemStatus } from "./modules/system/routes.js";
import { registerPlatformRoutes } from "./modules/platform/routes.js";
import { registerTenantRoutes } from "./modules/tenants/routes.js";
import { registerUnitRoutes } from "./modules/units/routes.js";
import { registerUserRoutes } from "./modules/users/routes.js";
import { authenticate, requirePermission, requirePlatformAdmin } from "./modules/auth/guard.js";
import { registerRealtimeRoutes } from "./realtime/routes.js";

export async function buildApp() {
  const config = getConfig();
  const app = Fastify({
    logger: {
      level: config.logLevel,
      redact: {
        paths: ["req.headers.authorization", "req.headers.cookie", "password", "passwordHash", "token", "trackingToken"],
        remove: true,
      },
    },
    trustProxy: config.isProd,
    requestIdHeader: "x-request-id",
    bodyLimit: 64 * 1024,
    disableRequestLogging: false,
  });

  app.setErrorHandler((error, request, reply) => sendError(reply, request, error));
  app.setNotFoundHandler((request, reply) => {
    reply.status(404).send({
      error: { code: "NOT_FOUND", message: "That route does not exist.", requestId: request.id },
    });
  });

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, { origin: config.corsOrigin, credentials: true });
  await app.register(cookie, { secret: config.cookieSecret });
  await app.register(rateLimit, { global: true, max: 300, timeWindow: "1 minute" });
  await app.register(websocket);
  await app.register(swagger, {
    mode: "static",
    specification: { document: openApiDocument as never },
  });
  await app.register(swaggerUi, { routePrefix: "/docs" });

  await registerSystemRoutes(app);
  await registerAuthRoutes(app);
  await registerTenantRoutes(app);
  await registerPlatformRoutes(app);
  await registerUserRoutes(app);
  await registerStationRoutes(app);
  await registerUnitRoutes(app);
  await registerIncidentRoutes(app);
  await registerDispatchRoutes(app);
  await registerNotificationRoutes(app);
  await registerContactRoutes(app);
  await registerAuditRoutes(app);
  await registerAnalyticsRoutes(app);
  await registerRealtimeRoutes(app);

  app.get("/api/v1/system/status", { preHandler: [authenticate, requirePlatformAdmin(), requirePermission("system:read")] }, async () => ({
    data: await systemStatus(),
  }));

  return app;
}
