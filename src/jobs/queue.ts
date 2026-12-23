import { Queue } from "bullmq";
import IORedis from "ioredis";

const redisUrl = process.env.REDIS_URL;
const redisHost = process.env.REDIS_HOST || "127.0.0.1";
const redisPort = Number(process.env.REDIS_PORT) || 6379;

export const connection = redisUrl
  ? new IORedis(redisUrl, { maxRetriesPerRequest: null })
  : new IORedis({
      host: redisHost,
      port: redisPort,
      maxRetriesPerRequest: null,
    });

connection.on("error", (err) => {
  console.error("Redis connection error:", err.message);
});

// Creating a queue and exporting
export const fileQueue = new Queue("fileQueue", { connection });

fileQueue.on("error", (err) => {
  console.error("Queue error:", err.message);
});
