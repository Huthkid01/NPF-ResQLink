import { getConfig } from "./config.js";
import { logger } from "./lib/logger.js";
import { buildApp } from "./app.js";
import { closeQueues, startEscalationWorker } from "./jobs/escalation-queue.js";
import { assertPermissionCatalog } from "./modules/auth/catalog.js";
import { escalateIfStale } from "./modules/incidents/service.js";
import { deliverNotification } from "./modules/notifications/service.js";
import { closeNotificationQueue, startNotificationWorker } from "./modules/notifications/queue.js";
import { prisma } from "./plugins/prisma.js";
import { closeRedis, connectRedis, getBullConnection, getRedis, getSubscriber } from "./plugins/redis.js";
import { realtime } from "./realtime/hub.js";
import { Redis } from "ioredis";

async function main() {
  const config = getConfig();
  await connectRedis();
  realtime.attach(getRedis(), getSubscriber());
  await assertPermissionCatalog();

  if (config.workerEnabled) {
    const workerConnection = new Redis(config.redisUrl, { maxRetriesPerRequest: null, enableReadyCheck: false });
    startEscalationWorker(workerConnection, escalateIfStale);
    startNotificationWorker(workerConnection, deliverNotification);
    getBullConnection();
  }

  const app = await buildApp();
  await app.listen({ host: config.apiHost, port: config.apiPort });
  logger.info(
    { port: config.apiPort, simulationMode: config.simulationMode, appName: config.appName },
    "api listening",
  );

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "shutting down");
    await app.close();
    await closeNotificationQueue();
    await closeQueues();
    await prisma.$disconnect();
    await closeRedis();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((error: unknown) => {
  logger.error({ err: error }, "api failed to start");
  process.exit(1);
});
