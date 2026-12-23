import { Queue } from "bullmq";
import IORedis from "ioredis";
import { env } from "../config/env";

export const connection = new IORedis(env.REDIS_URL, {
  maxRetriesPerRequest: null,
});

export const dropQueue = new Queue("dropQueue", { connection });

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
