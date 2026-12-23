import { Router, Request, Response } from "express";
import multer from "multer";
import * as bcrypt from "bcrypt";
import { z } from "zod";
import { prisma } from "../../prisma";
import { env } from "../../config/env";
import { getStorageProvider } from "../../services/storage";
import { generateUrlToken, sha256Hex } from "../../services/crypto";
import { enqueueVerifyDrop, scheduleExpireDrop } from "../../jobs/queue";
import { dispatchWebhooks } from "../../services/webhooks";

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_DROP_SIZE_MB * 1024 * 1024 },
});

const createDropSchema = z.object({
  originalFilename: z.string().min(1).max(255).optional(),
  ttlMinutes: z.coerce.number().int().min(1).max(10080).default(env.DEFAULT_TTL_MINUTES),
  maxDownloads: z.coerce.number().int().min(1).max(1000).optional(),
  passcode: z.string().min(1).max(128).optional(),
  isClientEncrypted: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .transform((v) => v === true || v === "true")
    .default(true),
});

router.post("/", upload.single("file"), async (req: Request, res: Response) => {
  try {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: "File is required" });
      return;
    }

    const parsed = createDropSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid parameters", details: parsed.error.flatten() });
      return;
    }

    const { ttlMinutes, maxDownloads, passcode, isClientEncrypted } = parsed.data;
    const originalFilename = parsed.data.originalFilename || file.originalname || "encrypted.fsec";

    const token = generateUrlToken(12);
    const deleteToken = generateUrlToken(18);
    const deleteTokenHash = sha256Hex(deleteToken);
    const passcodeHash = passcode ? await bcrypt.hash(passcode, 10) : null;
    const expiresAt = new Date(Date.now() + ttlMinutes * 60_000);

    const storage = getStorageProvider();
    const storageKey = `${token}.bin`;
    const storagePath = await storage.putObject(storageKey, file.buffer);

    const drop = await prisma.drop.create({
      data: {
        token,
        delete_token_hash: deleteTokenHash,
        original_filename: originalFilename,
        storage_path: storagePath,
        storage_driver: storage.driver,
        size_bytes: file.size,
        is_client_encrypted: isClientEncrypted,
        max_downloads: maxDownloads ?? null,
        passcode_hash: passcodeHash,
        expires_at: expiresAt,
        status: "active",
      },
    });

    const verifyJob = await prisma.job.create({
      data: { dropId: drop.id, job_type: "verify_drop", status: "queued" },
    });
    const expireJob = await prisma.job.create({
      data: { dropId: drop.id, job_type: "expire_drop", status: "queued" },
    });

    await Promise.allSettled([
      enqueueVerifyDrop(drop.id, verifyJob.id),
      scheduleExpireDrop(drop.id, expireJob.id, ttlMinutes * 60_000),
      dispatchWebhooks("drop.created", {
        token: drop.token,
        size_bytes: drop.size_bytes,
        expires_at: drop.expires_at,
      }),
    ]);

    res.status(201).json({
      token: drop.token,
      deleteToken,
      sharePath: `/s/${drop.token}`,
      expiresAt: drop.expires_at,
      maxDownloads: drop.max_downloads,
      sizeBytes: drop.size_bytes,
    });
  } catch (err) {
    console.error("Create drop failed:", err);
    res.status(500).json({ error: "Failed to create drop" });
  }
});

router.get("/:token", async (req: Request, res: Response) => {
  try {
    const drop = await prisma.drop.findUnique({ where: { token: req.params.token } });
    if (!drop) {
      res.status(404).json({ error: "Drop not found" });
      return;
    }

    const isExpired = drop.expires_at.getTime() <= Date.now() || drop.status === "expired";
    const isBurned =
      drop.status === "burned" ||
      (drop.max_downloads !== null && drop.download_count >= drop.max_downloads);

    if (isExpired || isBurned || drop.status === "deleted") {
      res.status(410).json({
        error: "Drop is no longer available",
        status: isExpired ? "expired" : isBurned ? "burned" : "deleted",
      });
      return;
    }

    res.json({
      token: drop.token,
      originalFilename: drop.original_filename,
      sizeBytes: drop.size_bytes,
      sha256Hash: drop.sha256_hash,
      detectedMime: drop.detected_mime,
      isClientEncrypted: drop.is_client_encrypted,
      maxDownloads: drop.max_downloads,
      downloadCount: drop.download_count,
      requiresPasscode: Boolean(drop.passcode_hash),
      expiresAt: drop.expires_at,
      status: drop.status,
    });
  } catch (err) {
    console.error("Get drop failed:", err);
    res.status(500).json({ error: "Failed to fetch drop metadata" });
  }
});

router.post("/:token/download", async (req: Request, res: Response) => {
  try {
    const drop = await prisma.drop.findUnique({ where: { token: req.params.token } });
    if (!drop) {
      res.status(404).json({ error: "Drop not found" });
      return;
    }

    if (drop.status !== "active" || drop.expires_at.getTime() <= Date.now()) {
      res.status(410).json({ error: "Drop has expired or been removed" });
      return;
    }

    if (drop.max_downloads !== null && drop.download_count >= drop.max_downloads) {
      res.status(410).json({ error: "Maximum download limit reached" });
      return;
    }

    if (drop.passcode_hash) {
      const passcode = typeof req.body?.passcode === "string" ? req.body.passcode : "";
      if (!passcode || !(await bcrypt.compare(passcode, drop.passcode_hash))) {
        res.status(401).json({ error: "Invalid or missing passcode" });
        return;
      }
    }

    const storage = getStorageProvider();
    const buffer = await storage.getObject(drop.storage_path);

    const nextCount = drop.download_count + 1;
    const willBurn = drop.max_downloads !== null && nextCount >= drop.max_downloads;

    await prisma.drop.update({
      where: { id: drop.id },
      data: {
        download_count: nextCount,
        status: willBurn ? "burned" : "active",
      },
    });

    if (willBurn) {
      await storage.deleteObject(drop.storage_path).catch(() => undefined);
    }

    await dispatchWebhooks("drop.downloaded", {
      token: drop.token,
      download_count: nextCount,
      burned: willBurn,
    });

    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${encodeURIComponent(drop.original_filename)}"`
    );
    res.setHeader("X-Original-Filename", encodeURIComponent(drop.original_filename));
    if (drop.sha256_hash) {
      res.setHeader("X-SHA256-Hash", drop.sha256_hash);
    }
    res.send(buffer);
  } catch (err) {
    console.error("Download drop failed:", err);
    res.status(500).json({ error: "Failed to download drop" });
  }
});

router.delete("/:token", async (req: Request, res: Response) => {
  try {
    const deleteToken =
      (req.headers["x-delete-token"] as string | undefined) ||
      (typeof req.body?.deleteToken === "string" ? req.body.deleteToken : undefined);

    if (!deleteToken) {
      res.status(400).json({ error: "X-Delete-Token header or deleteToken body is required" });
      return;
    }

    const drop = await prisma.drop.findUnique({ where: { token: req.params.token } });
    if (!drop) {
      res.status(404).json({ error: "Drop not found" });
      return;
    }

    if (sha256Hex(deleteToken) !== drop.delete_token_hash) {
      res.status(403).json({ error: "Invalid delete token" });
      return;
    }

    const storage = getStorageProvider();
    await storage.deleteObject(drop.storage_path).catch(() => undefined);
    await prisma.drop.update({
      where: { id: drop.id },
      data: { status: "deleted" },
    });

    res.json({ deleted: true, token: drop.token });
  } catch (err) {
    console.error("Delete drop failed:", err);
    res.status(500).json({ error: "Failed to delete drop" });
  }
});

export default router;
