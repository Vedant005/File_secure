import "dotenv/config";
import { Worker } from "bullmq";
import { connection } from "./queue";
import { prisma } from "../prisma";
import * as fs from "fs";
import * as crypto from "crypto";

const JOB_TYPE = "sha256_hash";

/**
 * BullMQ Worker to process files asynchronously
 *
 * Listens to the "fileQueue" queue and:
 * - Fetches the file by ID from the database
 * - Marks its status (and Job record) as "processing"
 * - Reads the file content from disk
 * - Generates a SHA-256 hash of the file
 * - Stores the hash as `extracted_data` and updates status to "processed"
 * - Marks the Job record as "completed" with `completed_at`
 * - If an error occurs, sets status to "failed", logs the error, and rethrows
 *
 * @param {object} job - Job data from the queue
 * @param {number} job.data.fileId - ID of the file to be processed
 */
export const worker = new Worker(
  "fileQueue",
  async (job) => {
    const { fileId } = job.data as { fileId: number };

    // Fetch the file record from the database using Prisma
    const file = await prisma.file.findUnique({ where: { id: fileId } });

    if (!file) {
      console.warn(`File record ${fileId} not found for job ${job.id}`);
      return;
    }

    const startedAt = new Date();

    // Update the file and job status to "processing" in the database
    await prisma.$transaction([
      prisma.file.update({
        where: { id: fileId },
        data: { status: "processing" },
      }),
      prisma.job.upsert({
        where: { fileId },
        update: {
          status: "processing",
          error_message: null,
          started_at: startedAt,
          completed_at: null,
        },
        create: {
          fileId,
          job_type: JOB_TYPE,
          status: "processing",
          started_at: startedAt,
        },
      }),
    ]);

    try {
      // Read the contents of the uploaded file from its storage path
      const fileBuffer = await fs.promises.readFile(file.storage_path);

      // Generate a SHA-256 hash of the file contents
      const hash = crypto.createHash("sha256").update(fileBuffer).digest("hex");

      // Simulate some processing time
      await new Promise((resolve) => setTimeout(resolve, 3000));

      const completedAt = new Date();

      // Update the file and job records to mark processing complete
      await prisma.$transaction([
        prisma.file.update({
          where: { id: fileId },
          data: {
            status: "processed",
            extracted_data: hash,
          },
        }),
        prisma.job.update({
          where: { fileId },
          data: {
            status: "completed",
            error_message: null,
            completed_at: completedAt,
          },
        }),
      ]);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      const completedAt = new Date();
      console.error(`Failed to process file ${fileId}:`, err);

      // If any error occurs during processing, mark file and job status as "failed"
      try {
        await prisma.$transaction([
          prisma.file.update({
            where: { id: fileId },
            data: { status: "failed" },
          }),
          prisma.job.update({
            where: { fileId },
            data: {
              status: "failed",
              error_message: errorMessage,
              completed_at: completedAt,
            },
          }),
        ]);
      } catch (dbErr) {
        console.error(`Failed to update failure status for file ${fileId}:`, dbErr);
      }

      // Rethrow so BullMQ marks the job as failed instead of completed
      throw err;
    }
  },
  { connection }
);

worker.on("completed", (job) => {
  console.log(`Job ${job.id} completed for file ${job.data?.fileId}`);
});

worker.on("failed", (job, err) => {
  console.error(`Job ${job?.id} failed for file ${job?.data?.fileId}:`, err.message);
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

console.log("File processing worker started and listening to fileQueue");
