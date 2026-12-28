import { Worker, Job as BullJob } from "bullmq";
import * as crypto from "crypto";
import FileType from "file-type";
import { connection, ensureCleanupSweepJob } from "./queue";
import { prisma } from "../prisma";
import { getStorageProvider } from "../services/storage";
import { dispatchWebhooks, deliverWebhookAttempt } from "../services/webhooks";

interface DropJobData {
  dropId?: string;
  jobId?: number;
  deliveryId?: number;
}

const HEADER_PEEK_BYTES = 4096;

async function hashAndPeekStream(
  stream: NodeJS.ReadableStream
): Promise<{ hash: string; peek: Buffer }> {
  const hasher = crypto.createHash("sha256");
  const peekChunks: Buffer[] = [];
  let peekLen = 0;

  for await (const chunk of stream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    hasher.update(buf);
    if (peekLen < HEADER_PEEK_BYTES) {
      const remaining = HEADER_PEEK_BYTES - peekLen;
      peekChunks.push(buf.subarray(0, remaining));
      peekLen += Math.min(buf.length, remaining);
    }
  }

  return {
    hash: hasher.digest("hex"),
    peek: Buffer.concat(peekChunks),
  };
}

async function handleVerifyDrop({ dropId, jobId }: DropJobData): Promise<void> {
  if (!dropId || !jobId) return;
  const drop = await prisma.drop.findUnique({ where: { id: dropId } });
  if (!drop || drop.status !== "active") return;

  await prisma.job.update({
    where: { id: jobId },
    data: { status: "processing", started_at: new Date() },
  });

  try {
    const storage = getStorageProvider();
    const stream = await storage.getObjectStream(drop.storage_path);
    const { hash, peek } = await hashAndPeekStream(stream);

    let detectedMime = "application/octet-stream";
    if (drop.is_client_encrypted) {
      detectedMime =
        drop.encryption_mode === "age"
          ? "application/x-age-encrypted"
          : "application/octet-stream";
    } else if (peek.length > 0) {
      const ft = await FileType.fromBuffer(peek);
      if (ft?.mime) detectedMime = ft.mime;
    }

    await prisma.drop.update({
      where: { id: dropId },
      data: {
        sha256_hash: hash,
        detected_mime: detectedMime,
      },
    });

    await prisma.job.update({
      where: { id: jobId },
      data: { status: "completed", completed_at: new Date() },
    });

    await dispatchWebhooks("drop.verified", {
      token: drop.token,
      sha256_hash: hash,
      detected_mime: detectedMime,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Verification failed";
    await prisma.job.update({
      where: { id: jobId },
      data: {
        status: "failed",
        error_message: message,
        completed_at: new Date(),
      },
    });
    throw err;
  }
}

async function handleExpireDrop({ dropId, jobId }: DropJobData): Promise<void> {
  if (!dropId || !jobId) return;
  const drop = await prisma.drop.findUnique({ where: { id: dropId } });
  if (!drop) return;

  await prisma.job.update({
    where: { id: jobId },
    data: { status: "processing", started_at: new Date() },
  });

  try {
    if (drop.status === "active" || drop.status === "pending") {
      const storage = getStorageProvider();
      await storage.deleteObject(drop.storage_path).catch(() => undefined);
      await prisma.drop.update({
        where: { id: dropId },
        data: { status: "expired" },
      });
      await dispatchWebhooks("drop.expired", { token: drop.token });
    }

    await prisma.job.update({
      where: { id: jobId },
      data: { status: "completed", completed_at: new Date() },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Expiration failed";
    await prisma.job.update({
      where: { id: jobId },
      data: {
        status: "failed",
        error_message: message,
        completed_at: new Date(),
      },
    });
    throw err;
  }
}

async function handleSweepExpiredDrops(): Promise<void> {
  const expiredDrops = await prisma.drop.findMany({
    where: {
      status: { in: ["active", "pending"] },
      expires_at: { lte: new Date() },
    },
    select: { id: true, token: true, storage_path: true },
    take: 100,
  });

  if (expiredDrops.length === 0) return;
  const storage = getStorageProvider();

  for (const drop of expiredDrops) {
    await storage.deleteObject(drop.storage_path).catch(() => undefined);
    await prisma.drop.update({
      where: { id: drop.id },
      data: { status: "expired" },
    });
    await dispatchWebhooks("drop.expired", { token: drop.token });
  }
}

const worker = new Worker<DropJobData>(
  "dropQueue",
  async (job: BullJob<DropJobData>) => {
    if (job.name === "verify_drop") {
      await handleVerifyDrop(job.data);
    } else if (job.name === "expire_drop") {
      await handleExpireDrop(job.data);
    } else if (job.name === "sweep_expired_drops") {
      await handleSweepExpiredDrops();
    } else if (job.name === "deliver_webhook" && job.data.deliveryId) {
      await deliverWebhookAttempt(job.data.deliveryId);
    }
  },
  { connection }
);

worker.on("ready", () => {
  console.log("File_secure worker is ready and listening on dropQueue");
  ensureCleanupSweepJob().catch((err) => {
    console.error("Failed to schedule sweep job:", err.message);
  });
});

worker.on("failed", (job, err) => {
  console.error(`Job ${job?.name} (${job?.id}) failed:`, err.message);
});

worker.on("error", (err) => {
  console.error("Worker error:", err.message);
});

const shutdown = async () => {
  await worker.close();
  await connection.quit();
  await prisma.$disconnect();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
