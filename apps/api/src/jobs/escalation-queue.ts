import { Queue, Worker, type ConnectionOptions } from "bullmq";
import { logger } from "../lib/logger.js";

export const ESCALATION_QUEUE = "incident-escalation";

type EscalationJob = {
  incidentId: string;
};

let queue: Queue<EscalationJob> | null = null;
let worker: Worker<EscalationJob> | null = null;

export function getEscalationQueue(connection: ConnectionOptions): Queue<EscalationJob> {
  queue ??= new Queue<EscalationJob>(ESCALATION_QUEUE, { connection });
  return queue;
}

export async function scheduleEscalation(
  connection: ConnectionOptions,
  incidentId: string,
  delayMs: number,
): Promise<void> {
  try {
    await getEscalationQueue(connection).add(
      "escalate",
      { incidentId },
      {
        delay: delayMs,
        jobId: `escalate:${incidentId}`,
        removeOnComplete: 1000,
        removeOnFail: 1000,
        attempts: 3,
        backoff: { type: "exponential", delay: 2000 },
      },
    );
  } catch (error) {
    logger.error({ err: error, incidentId }, "failed to schedule escalation");
  }
}

export function startEscalationWorker(
  connection: ConnectionOptions,
  handler: (incidentId: string) => Promise<void>,
): Worker<EscalationJob> {
  worker = new Worker<EscalationJob>(
    ESCALATION_QUEUE,
    async (job) => {
      await handler(job.data.incidentId);
    },
    { connection },
  );
  worker.on("failed", (job, error) => {
    logger.error({ err: error, jobId: job?.id }, "escalation job failed");
  });
  return worker;
}

export async function closeQueues(): Promise<void> {
  await worker?.close();
  await queue?.close();
  worker = null;
  queue = null;
}
