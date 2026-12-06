import { Queue, Worker, type ConnectionOptions } from "bullmq";
import { logger } from "../../lib/logger.js";

export const NOTIFICATION_QUEUE = "notification-delivery";

type DeliveryJob = { notificationId: string };

let queue: Queue<DeliveryJob> | null = null;
let worker: Worker<DeliveryJob> | null = null;

export function getNotificationQueue(connection: ConnectionOptions): Queue<DeliveryJob> {
  queue ??= new Queue<DeliveryJob>(NOTIFICATION_QUEUE, { connection });
  return queue;
}

export async function enqueueNotificationDelivery(connection: ConnectionOptions, notificationIds: string[]): Promise<void> {
  if (notificationIds.length === 0) return;
  await getNotificationQueue(connection).addBulk(
    notificationIds.map((notificationId) => ({
      name: "deliver",
      data: { notificationId },
      opts: { attempts: 3, backoff: { type: "exponential", delay: 2000 }, removeOnComplete: 1000, removeOnFail: 5000 },
    })),
  );
}

export function startNotificationWorker(
  connection: ConnectionOptions,
  handler: (notificationId: string) => Promise<void>,
): Worker<DeliveryJob> {
  worker = new Worker<DeliveryJob>(NOTIFICATION_QUEUE, async (job) => handler(job.data.notificationId), { connection });
  worker.on("failed", (job, error) => {
    logger.error({ err: error, jobId: job?.id, notificationId: job?.data.notificationId }, "notification delivery failed");
  });
  return worker;
}

export async function closeNotificationQueue(): Promise<void> {
  await worker?.close();
  await queue?.close();
  worker = null;
  queue = null;
}
