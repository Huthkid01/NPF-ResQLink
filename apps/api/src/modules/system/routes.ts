import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { distanceMeters } from "@resqlink/shared";
import { getConfig } from "../../config.js";
import { getEscalationQueue } from "../../jobs/escalation-queue.js";
import { prisma } from "../../plugins/prisma.js";
import { getBullConnection, getRedis } from "../../plugins/redis.js";
import { smsGatewayLabel, webPushGatewayLabel } from "../notifications/adapters.js";
import { commandIntegrationStatus } from "../integrations/command.js";
import { reverseGeocode } from "../geolocation/reverse-geocode.js";
import { driveRoute } from "../geolocation/drive-route.js";
import { authenticate, requireAnyPermission } from "../auth/guard.js";

export type DependencyReport = {
  database: "ok" | "error";
  postgis: "ok" | "error";
  redis: "ok" | "error";
  postgisVersion: string | null;
};

export async function checkDependencies(): Promise<DependencyReport> {
  const report: DependencyReport = { database: "error", postgis: "error", redis: "error", postgisVersion: null };
  try {
    await prisma.$queryRaw`SELECT 1`;
    report.database = "ok";
    const rows = await prisma.$queryRaw<Array<{ version: string }>>`SELECT PostGIS_Version() AS version`;
    report.postgisVersion = rows[0]?.version ?? null;
    report.postgis = report.postgisVersion ? "ok" : "error";
  } catch {
    report.database = report.database === "ok" ? "ok" : "error";
  }
  try {
    const pong = await getRedis().ping();
    report.redis = pong === "PONG" ? "ok" : "error";
  } catch {
    report.redis = "error";
  }
  return report;
}

export async function registerSystemRoutes(app: FastifyInstance) {
  const config = getConfig();

  app.get("/api/v1/public/config", async () => ({
    data: {
      appName: config.appName,
      simulationMode: config.simulationMode,
      country: "NG",
      commandIntegration: commandIntegrationStatus(config.simulationMode),
      smsGateway: smsGatewayLabel(config.smsProvider, config.smsHttpUrl),
      webPush: webPushGatewayLabel(config.webPushPublicKey, config.webPushPrivateKey, config.webPushSubject),
      emailGateway: "not_configured",
    },
  }));

  app.get("/api/v1/public/nearest-station", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request, reply) => {
    const parsed = z.object({
      latitude: z.coerce.number().gte(-90).lte(90),
      longitude: z.coerce.number().gte(-180).lte(180),
    }).safeParse(request.query);
    if (!parsed.success) {
      return reply.status(400).send({
        error: { code: "VALIDATION_ERROR", message: "A latitude and longitude are required.", requestId: request.id },
      });
    }
    const stations = await prisma.policeStation.findMany({
      where: {
        status: "active",
        deletedAt: null,
        tenant: { status: "active", deletedAt: null, settings: { sosEnabled: true } },
      },
      select: { name: true, code: true, address: true, latitude: true, longitude: true, isSimulated: true },
      take: 200,
    });
    const nearest = stations
      .map((station) => ({
        ...station,
        distanceMeters: distanceMeters(parsed.data, station),
      }))
      .sort((left, right) => left.distanceMeters - right.distanceMeters)[0] ?? null;
    return { data: nearest };
  });

  app.get("/api/v1/public/address", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request, reply) => {
    const parsed = z.object({
      latitude: z.coerce.number().gte(-90).lte(90),
      longitude: z.coerce.number().gte(-180).lte(180),
    }).safeParse(request.query);
    if (!parsed.success) {
      return reply.status(400).send({
        error: { code: "VALIDATION_ERROR", message: "A latitude and longitude are required.", requestId: request.id },
      });
    }
    if (!config.geoapifyApiKey) {
      return reply.status(503).send({
        error: {
          code: "GEOCODING_NOT_CONFIGURED",
          message: "A street address was not looked up. The GPS coordinates remain the location.",
          requestId: request.id,
        },
      });
    }
    try {
      const address = await reverseGeocode(parsed.data.latitude, parsed.data.longitude, config.geoapifyApiKey);
      return { data: address };
    } catch {
      return reply.status(502).send({
        error: {
          code: "GEOCODING_FAILED",
          message: "The street address was not looked up. The GPS coordinates remain the location.",
          requestId: request.id,
        },
      });
    }
  });

  app.get(
    "/api/v1/routes/drive",
    { preHandler: [authenticate, requireAnyPermission(["incidents:read", "units:read"])], config: { rateLimit: { max: 30, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const parsed = z.object({
        fromLatitude: z.coerce.number().gte(-90).lte(90),
        fromLongitude: z.coerce.number().gte(-180).lte(180),
        toLatitude: z.coerce.number().gte(-90).lte(90),
        toLongitude: z.coerce.number().gte(-180).lte(180),
      }).safeParse(request.query);
      if (!parsed.success) {
        return reply.status(400).send({
          error: { code: "VALIDATION_ERROR", message: "A start point and a destination are required.", requestId: request.id },
        });
      }
      if (!config.geoapifyApiKey) {
        return reply.status(503).send({
          error: {
            code: "ROUTING_NOT_CONFIGURED",
            message: "A road route was not calculated. The destination remains the report GPS point.",
            requestId: request.id,
          },
        });
      }
      try {
        const route = await driveRoute(
          { latitude: parsed.data.fromLatitude, longitude: parsed.data.fromLongitude },
          { latitude: parsed.data.toLatitude, longitude: parsed.data.toLongitude },
          config.geoapifyApiKey,
        );
        if (!route) {
          return reply.status(502).send({
            error: { code: "ROUTING_FAILED", message: "A road route was not calculated. The destination remains the report GPS point.", requestId: request.id },
          });
        }
        return { data: route };
      } catch {
        return reply.status(502).send({
          error: { code: "ROUTING_FAILED", message: "A road route was not calculated. The destination remains the report GPS point.", requestId: request.id },
        });
      }
    },
  );

  app.get("/health", async () => ({ status: "ok", service: "resqlink-api" }));

  app.get("/ready", async (_request, reply) => {
    const dependencies = await checkDependencies();
    const ready = dependencies.database === "ok" && dependencies.postgis === "ok" && dependencies.redis === "ok";
    return reply.status(ready ? 200 : 503).send({ status: ready ? "ready" : "not_ready", dependencies });
  });
}

export async function systemStatus() {
  const config = getConfig();
  const dependencies = await checkDependencies();
  let queue = { waiting: 0, delayed: 0, active: 0, failed: 0 };
  try {
    const counts = await getEscalationQueue(getBullConnection()).getJobCounts("waiting", "delayed", "active", "failed");
    queue = {
      waiting: counts.waiting ?? 0,
      delayed: counts.delayed ?? 0,
      active: counts.active ?? 0,
      failed: counts.failed ?? 0,
    };
  } catch {
    queue = { waiting: 0, delayed: 0, active: 0, failed: 0 };
  }
  return {
    appName: config.appName,
    simulationMode: config.simulationMode,
    uptimeSeconds: Math.round(process.uptime()),
    ...dependencies,
    queue,
    commandIntegration: commandIntegrationStatus(config.simulationMode),
    smsGateway: smsGatewayLabel(config.smsProvider, config.smsHttpUrl),
    webPush: webPushGatewayLabel(config.webPushPublicKey, config.webPushPrivateKey, config.webPushSubject),
    emailGateway: "not_configured",
  };
}
