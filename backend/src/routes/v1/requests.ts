import { Router, Request, Response, NextFunction } from "express";
import multer from "multer";
import * as fs from "fs";
import * as path from "path";
import { z } from "zod";
import { prisma } from "../../prisma";
import { env } from "../../config/env";
import { getStorageProvider } from "../../services/storage";
import {
  generateUrlToken,
  sha256Hex,
  timingSafeEqualHex,
} from "../../services/crypto";
import { enqueueVerifyDrop, scheduleExpireDrop } from "../../jobs/queue";
import { dispatchWebhooks } from "../../services/webhooks";
import { AppError } from "../../middleware/errorHandler";

const router = Router();

const tempDir = env.UPLOAD_TEMP_DIR
  ? path.resolve(env.UPLOAD_TEMP_DIR)
  : path.resolve(env.STORAGE_LOCAL_DIR, ".tmp");
fs.mkdirSync(tempDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, tempDir),
    filename: (_req, _file, cb) => cb(null, `${Date.now()}-${generateUrlToken(8)}.part`),
  }),
  limits: { fileSize: env.MAX_DROP_SIZE_MB * 1024 * 1024 },
});

const createRequestSchema = z.object({
  label: z.string().trim().min(1).max(160),
  recipientPublicKey: z
    .string()
    .trim()
    .refine((v) => v.startsWith("age1"), "Public key must be a valid age recipient (age1...)")
    .optional(),
  maxSubmissions: z.coerce.number().int().min(1).max(100).default(10),
  ttlMinutes: z.coerce.number().int().min(5).max(10080).default(1440),
});

const submitSchema = z.object({
  encryptedMeta: z.string().min(1).max(65536).optional(),
  encryptionMode: z.enum(["age", "url-fragment", "password"]).default("age"),
  isBundle: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .transform((v) => v === true || v === "true")
    .default(false),
  kdfSalt: z.string().max(128).optional(),
  kdfMemoryKiB: z.coerce.number().int().min(1024).max(262144).optional(),
  kdfIterations: z.coerce.number().int().min(1).max(16).optional(),
  chunkNoncePrefix: z.string().max(64).optional(),
  chunkSize: z.coerce.number().int().min(4096).max(16 * 1024 * 1024).optional(),
  authKeyHash: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
  originalFilename: z.string().min(1).max(255).optional(),
});

// Create a Reverse Share ("Request a File") encrypted dropbox link
router.post("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = createRequestSchema.parse(req.body);
    const token = generateUrlToken(12);
    const adminToken = generateUrlToken(20);
    const expiresAt = new Date(Date.now() + data.ttlMinutes * 60_000);

    const request = await prisma.dropRequest.create({
      data: {
        token,
        admin_token_hash: sha256Hex(adminToken),
        label: data.label,
        recipient_public_key: data.recipientPublicKey ?? null,
        max_submissions: data.maxSubmissions,
        expires_at: expiresAt,
        status: "active",
      },
      select: {
        token: true,
        label: true,
        recipient_public_key: true,
        max_submissions: true,
        expires_at: true,
        status: true,
        created_at: true,
      },
    });

    res.status(201).json({
      token: request.token,
      adminToken,
      requestPath: `/r/${request.token}`,
      label: request.label,
      recipientPublicKey: request.recipient_public_key,
      maxSubmissions: request.max_submissions,
      expiresAt: request.expires_at,
      status: request.status,
    });
  } catch (err) {
    next(err);
  }
});

// Public metadata for anonymous sender UI
router.get("/:token", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const request = await prisma.dropRequest.findUnique({
      where: { token: String(req.params.token) },
      select: {
        token: true,
        label: true,
        recipient_public_key: true,
        max_submissions: true,
        submission_count: true,
        expires_at: true,
        status: true,
      },
    });
    if (!request) throw new AppError(404, "File request not found");

    const isExpired =
      request.expires_at.getTime() <= Date.now() || request.status === "expired";
    const isFull =
      request.max_submissions !== null &&
      request.submission_count >= request.max_submissions;

    if (isExpired || request.status === "closed" || isFull) {
      res.status(410).json({
        error: "File request is no longer accepting submissions",
        status: isExpired ? "expired" : isFull ? "full" : "closed",
      });
      return;
    }

    res.json({
      token: request.token,
      label: request.label,
      recipientPublicKey: request.recipient_public_key,
      maxSubmissions: request.max_submissions,
      submissionCount: request.submission_count,
      expiresAt: request.expires_at,
      status: request.status,
    });
  } catch (err) {
    next(err);
  }
});

// Anonymous sender submits an encrypted file to the dropbox
router.post(
  "/:token/upload",
  upload.single("file"),
  async (req: Request, res: Response, next: NextFunction) => {
    const tempPath = req.file?.path;
    try {
      const file = req.file;
      if (!file) throw new AppError(400, "Encrypted file is required");

      const data = submitSchema.parse(req.body);
      const reqToken = String(req.params.token);

      const request = await prisma.dropRequest.findUnique({ where: { token: reqToken } });
      if (!request) throw new AppError(404, "File request not found");

      if (request.status !== "active" || request.expires_at.getTime() <= Date.now()) {
        throw new AppError(410, "File request has expired or been closed");
      }

      // Atomically claim a submission slot
      const claimed = await prisma.$transaction(async (tx) => {
        const resUpdate = await tx.dropRequest.updateMany({
          where: {
            id: request.id,
            status: "active",
            expires_at: { gt: new Date() },
            ...(request.max_submissions !== null
              ? { submission_count: { lt: request.max_submissions } }
              : {}),
          },
          data: { submission_count: { increment: 1 } },
        });
        if (resUpdate.count === 0) return null;
        return tx.dropRequest.findUniqueOrThrow({ where: { id: request.id } });
      });

      if (!claimed) {
        throw new AppError(410, "File request has reached its submission limit");
      }

      const dropToken = generateUrlToken(12);
      const deleteToken = generateUrlToken(18);
      const storage = getStorageProvider();
      const storagePath = await storage.putFromPath(`${dropToken}.bin`, file.path);

      const drop = await prisma.drop.create({
        data: {
          token: dropToken,
          delete_token_hash: sha256Hex(deleteToken),
          original_filename: data.encryptedMeta
            ? "encrypted.bin"
            : data.originalFilename || "submission.age",
          encrypted_meta: data.encryptedMeta ?? null,
          encryption_mode: data.encryptionMode,
          is_bundle: data.isBundle,
          kdf_salt: data.kdfSalt ?? null,
          kdf_memory_kib: data.kdfMemoryKiB ?? null,
          kdf_iterations: data.kdfIterations ?? null,
          chunk_nonce_prefix: data.chunkNoncePrefix ?? null,
          chunk_size: data.chunkSize ?? null,
          auth_key_hash: data.authKeyHash?.toLowerCase() ?? null,
          storage_path: storagePath,
          storage_driver: storage.driver,
          size_bytes: file.size,
          is_client_encrypted: true,
          expires_at: claimed.expires_at,
          status: "active",
          requestId: claimed.id,
        },
      });

      const verifyJob = await prisma.job.create({
        data: { dropId: drop.id, job_type: "verify_drop", status: "queued" },
      });
      const expireJob = await prisma.job.create({
        data: { dropId: drop.id, job_type: "expire_drop", status: "queued" },
      });
      const delayMs = Math.max(0, drop.expires_at.getTime() - Date.now());

      await Promise.allSettled([
        enqueueVerifyDrop(drop.id, verifyJob.id),
        scheduleExpireDrop(drop.id, expireJob.id, delayMs),
        dispatchWebhooks("drop.created", {
          token: drop.token,
          request_token: claimed.token,
          size_bytes: drop.size_bytes,
          expires_at: drop.expires_at,
        }),
      ]);

      res.status(201).json({
        submitted: true,
        dropToken: drop.token,
        sizeBytes: drop.size_bytes,
        expiresAt: drop.expires_at,
      });
    } catch (err) {
      next(err);
    } finally {
      if (tempPath) {
        await fs.promises.unlink(tempPath).catch(() => undefined);
      }
    }
  }
);

// List submissions for the requester (requires X-Request-Admin-Token)
router.get(
  "/:token/submissions",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const adminToken = req.headers["x-request-admin-token"] as string | undefined;
      if (!adminToken) {
        throw new AppError(400, "X-Request-Admin-Token header is required");
      }

      const request = await prisma.dropRequest.findUnique({
        where: { token: String(req.params.token) },
        select: {
          token: true,
          label: true,
          status: true,
          admin_token_hash: true,
          submission_count: true,
          max_submissions: true,
          expires_at: true,
          drops: {
            orderBy: { created_at: "desc" },
            select: {
              token: true,
              original_filename: true,
              encrypted_meta: true,
              encryption_mode: true,
              is_bundle: true,
              size_bytes: true,
              sha256_hash: true,
              status: true,
              download_count: true,
              created_at: true,
              expires_at: true,
            },
          },
        },
      });

      if (!request) throw new AppError(404, "File request not found");
      if (!timingSafeEqualHex(sha256Hex(adminToken), request.admin_token_hash)) {
        throw new AppError(403, "Invalid request admin token");
      }

      res.json({
        token: request.token,
        label: request.label,
        status: request.status,
        submissionCount: request.submission_count,
        maxSubmissions: request.max_submissions,
        expiresAt: request.expires_at,
        submissions: request.drops,
      });
    } catch (err) {
      next(err);
    }
  }
);

// Close a file request link
router.delete("/:token", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const adminToken = req.headers["x-request-admin-token"] as string | undefined;
    if (!adminToken) {
      throw new AppError(400, "X-Request-Admin-Token header is required");
    }

    const request = await prisma.dropRequest.findUnique({
      where: { token: String(req.params.token) },
      select: { id: true, token: true, admin_token_hash: true },
    });
    if (!request) throw new AppError(404, "File request not found");
    if (!timingSafeEqualHex(sha256Hex(adminToken), request.admin_token_hash)) {
      throw new AppError(403, "Invalid request admin token");
    }

    await prisma.dropRequest.update({
      where: { id: request.id },
      data: { status: "closed" },
    });

    res.json({ closed: true, token: request.token });
  } catch (err) {
    next(err);
  }
});

export default router;
