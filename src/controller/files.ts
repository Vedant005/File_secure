import { Request, Response } from "express";
import { prisma } from "../prisma";
import { fileQueue } from "../jobs/queue";

const JOB_TYPE = "sha256_hash";

// Upload File
/**
 * Handle file upload by an authenticated user and enqueue it for processing
 * @param {Request} req - Express request object containing the file and metadata (title, description)
 * @param {Response} res - Express response object returning file ID and upload status
 */
export const uploadFile = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.id;
    const { title, description } = req.body ?? {};

    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const file = req.file;
    if (!file) {
      res.status(400).json({ error: "No file uploaded" });
      return;
    }

    const newFile = await prisma.$transaction(async (tx) => {
      const createdFile = await tx.file.create({
        data: {
          userId,
          original_filename: file.originalname,
          storage_path: file.path,
          title,
          description,
          status: "uploaded",
        },
      });

      await tx.job.create({
        data: {
          fileId: createdFile.id,
          job_type: JOB_TYPE,
          status: "queued",
        },
      });

      return createdFile;
    });

    // BullMQ queue
    try {
      await fileQueue.add("processFile", { fileId: newFile.id });
    } catch (queueError) {
      const errorMessage =
        queueError instanceof Error ? queueError.message : String(queueError);
      console.error(`Failed to enqueue file ${newFile.id}:`, queueError);
      try {
        await prisma.$transaction([
          prisma.file.update({
            where: { id: newFile.id },
            data: { status: "failed" },
          }),
          prisma.job.update({
            where: { fileId: newFile.id },
            data: {
              status: "failed",
              error_message: errorMessage,
              completed_at: new Date(),
            },
          }),
        ]);
      } catch (dbError) {
        console.error(`Failed to mark file ${newFile.id} as failed:`, dbError);
      }
      res.status(500).json({ error: "Failed to enqueue file processing" });
      return;
    }

    res.status(201).json({ id: newFile.id, status: "uploaded" });
  } catch (error) {
    console.error("Upload file error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

// Get File Status
/**
 * Fetch the status and metadata of a user's uploaded file
 * @param {Request} req - Express request object with the file ID as a route param
 * @param {Response} res - Express response object returning file details and processing status
 */
export const getFileStatus = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const rawId = req.params.id;
    const fileId = Number(rawId);
    if (!/^\d+$/.test(rawId) || !Number.isSafeInteger(fileId) || fileId <= 0) {
      res.status(400).json({ error: "Invalid file ID" });
      return;
    }

    const file = await prisma.file.findUnique({
      where: { id: fileId },
      include: { job: true },
    });

    if (!file || file.userId !== userId) {
      res.status(404).json({ error: "File not found or unauthorized" });
      return;
    }

    res.json({
      id: file.id,
      title: file.title,
      description: file.description,
      status: file.status,
      extracted_data: file.extracted_data,
      uploaded_at: file.uploaded_at,
      original_filename: file.original_filename,
      job: file.job
        ? {
            job_type: file.job.job_type,
            status: file.job.status,
            error_message: file.job.error_message,
            started_at: file.job.started_at,
            completed_at: file.job.completed_at,
          }
        : null,
    });
  } catch (error) {
    console.error("Get file status error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};
