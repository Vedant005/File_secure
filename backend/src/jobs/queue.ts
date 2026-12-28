import { Queue } from "bullmq";
import IORedis from "ioredis";
import { env } from "../config/env";

export const connection = new IORedis(env.REDIS_URL, {
  maxRetriesPerRequest: null,
  lazyConnect: env.NODE_ENV === "test",
});

connection.on("error", (err) => {
  if (env.NODE_ENV !== "test") {
    console.error("Redis connection error:", err.message);
  }
});

export const dropQueue = new Queue("dropQueue", { connection });

dropQueue.on("error", (err) => {
  if (env.NODE_ENV !== "test") {
    console.error("BullMQ queue error:", err.message);
  }
});

export async function enqueueVerifyDrop(dropId: string, jobId: number): Promise<void> {
  await dropQueue.add(
    "verify_drop",
    { dropId, jobId },
    { attempts: 3, backoff: { type: "exponential", delay: 2000 }, removeOnComplete: true }
  );
}

export async function scheduleExpireDrop(
  dropId: string,
  jobId: number,
  delayMs: number
): Promise<void> {
  await dropQueue.add(
    "expire_drop",
    { dropId, jobId },
    { delay: Math.max(0, delayMs), removeOnComplete: true }
  );
}

export async function enqueueWebhookDelivery(deliveryId: number): Promise<void> {
  await dropQueue.add(
    "deliver_webhook",
    { deliveryId },
    { attempts: 5, backoff: { type: "exponential", delay: 3000 }, removeOnComplete: true }
  );
}

export async function ensureCleanupSweepJob(): Promise<void> {
  await dropQueue.upsertJobScheduler(
    "sweep-expired-drops",
    { every: 10 * 60 * 1000 },
    { name: "sweep_expired_drops", data: {} }
  );
}
