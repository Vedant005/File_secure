import { Worker, Job as BullJob } from "bullmq";
import FileType from "file-type";
import { connection } from "./queue";
import { prisma } from "../prisma";
import { getStorageProvider } from "../services/storage";
import { FSEC_MAGIC, sha256Hex } from "../services/crypto";
import { dispatchWebhooks } from "../services/webhooks";

interface DropJobData {
  dropId: string;
  jobId: number;
}

async function handleVerifyDrop({ dropId, jobId }: DropJobData): Promise<void> {
  const drop = await prisma.drop.findUnique({ where: { id: dropId } });
  if (!drop || drop.status === "deleted" || drop.status === "expired") return;

  await prisma.job.update({
    where: { id: jobId },
    data: { status: "processing", started_at: new Date() },
  });

  try {
    const storage = getStorageProvider();
    const buffer = await storage.getObject(drop.storage_path);
    const hash = sha256Hex(buffer);

    let detectedMime = "application/octet-stream";
    if (buffer.length >= 4 && buffer.subarray(0, 4).equals(FSEC_MAGIC)) {
      detectedMime = "application/x-fsec-encrypted";
    } else {
      const ft = await FileType.fromBuffer(buffer);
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
  const drop = await prisma.drop.findUnique({ where: { id: dropId } });
  if (!drop) return;

  await prisma.job.update({
    where: { id: jobId },
    data: { status: "processing", started_at: new Date() },
  });

  try {
    if (drop.status === "active") {
      const storage = getStorageProvider();
      await storage.deleteObject(drop.storage_path);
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

const worker = new Worker<DropJobData>(
  "dropQueue",
  async (job: BullJob<DropJobData>) => {
    if (job.name === "verify_drop") {
      await handleVerifyDrop(job.data);
    } else if (job.name === "expire_drop") {
      await handleExpireDrop(job.data);
    }
  },
  { connection },
);

worker.on("ready", () => {
  console.log("File_secure worker is ready and listening on dropQueue");
});

worker.on("failed", (job, err) => {
  console.error(`Job ${job?.name} (${job?.id}) failed:`, err.message);
});

const shutdown = async () => {
  await worker.close();
  await connection.quit();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
