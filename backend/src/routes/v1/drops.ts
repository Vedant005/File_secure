import { Router, Request, Response, NextFunction } from "express";
import multer from "multer";
import * as bcrypt from "bcrypt";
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

const createDropSchema = z.object({
  originalFilename: z.string().min(1).max(255).optional(),
  encryptedMeta: z.string().min(1).max(65536).optional(),
  encryptionMode: z.enum(["url-fragment", "password", "age"]).default("url-fragment"),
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
  ttlMinutes: z.coerce.number().int().min(1).max(10080).default(env.DEFAULT_TTL_MINUTES),
  maxDownloads: z.coerce.number().int().min(1).max(1000).optional(),
  passcode: z.string().min(1).max(128).optional(),
  isClientEncrypted: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .transform((v) => v === true || v === "true")
    .default(true),
});

const presignSchema = z.object({
  sizeBytes: z.coerce
    .number()
    .int()
    .positive()
    .max(env.MAX_DROP_SIZE_MB * 1024 * 1024),
  encryptedMeta: z.string().min(1).max(65536).optional(),
  encryptionMode: z.enum(["url-fragment", "password", "age"]).default("url-fragment"),
  isBundle: z.boolean().default(false),
  kdfSalt: z.string().max(128).optional(),
  kdfMemoryKiB: z.number().int().min(1024).max(262144).optional(),
  kdfIterations: z.number().int().min(1).max(16).optional(),
  chunkNoncePrefix: z.string().max(64).optional(),
  chunkSize: z.number().int().min(4096).max(16 * 1024 * 1024).optional(),
  authKeyHash: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
  ttlMinutes: z.number().int().min(1).max(10080).default(env.DEFAULT_TTL_MINUTES),
  maxDownloads: z.number().int().min(1).max(1000).optional(),
  passcode: z.string().min(1).max(128).optional(),
});

function toPublicDrop(drop: {
  token: string;
  original_filename: string;
  encrypted_meta: string | null;
  encryption_mode: string;
  is_bundle: boolean;
  kdf_salt: string | null;
  kdf_memory_kib: number | null;
  kdf_iterations: number | null;
  chunk_nonce_prefix: string | null;
  chunk_size: number | null;
  size_bytes: number;
  sha256_hash: string | null;
  detected_mime: string | null;
  is_client_encrypted: boolean;
  max_downloads: number | null;
  download_count: number;
  passcode_hash: string | null;
  auth_key_hash: string | null;
  expires_at: Date;
  status: string;
  created_at: Date;
}) {
  return {
    token: drop.token,
    originalFilename: drop.original_filename,
    encryptedMeta: drop.encrypted_meta,
    encryptionMode: drop.encryption_mode,
    isBundle: drop.is_bundle,
    kdfSalt: drop.kdf_salt,
    kdfMemoryKiB: drop.kdf_memory_kib,
    kdfIterations: drop.kdf_iterations,
    chunkNoncePrefix: drop.chunk_nonce_prefix,
    chunkSize: drop.chunk_size,
    sizeBytes: drop.size_bytes,
    sha256Hash: drop.sha256_hash,
    detectedMime: drop.detected_mime,
    isClientEncrypted: drop.is_client_encrypted,
    maxDownloads: drop.max_downloads,
    downloadCount: drop.download_count,
    requiresPasscode: Boolean(drop.passcode_hash),
    requiresAuthKey: Boolean(drop.auth_key_hash),
    expiresAt: drop.expires_at,
    status: drop.status,
    createdAt: drop.created_at,
  };
}

// Optional presigned direct-to-S3/R2 upload for large files on free-tier hosting
router.post("/presign", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const storage = getStorageProvider();
    if (!storage.getPresignedUploadUrl) {
      throw new AppError(
        501,
        "Presigned direct uploads require STORAGE_DRIVER=s3 (S3 / Cloudflare R2 / MinIO)"
      );
    }

    const data = presignSchema.parse(req.body);
    const token = generateUrlToken(12);
    const deleteToken = generateUrlToken(18);
    const passcodeHash = data.passcode ? await bcrypt.hash(data.passcode, 10) : null;
    const expiresAt = new Date(Date.now() + data.ttlMinutes * 60_000);
    const storageKey = `${token}.bin`;

    const uploadUrl = await storage.getPresignedUploadUrl(storageKey, 900);

    const drop = await prisma.drop.create({
      data: {
        token,
        delete_token_hash: sha256Hex(deleteToken),
        original_filename: "encrypted.bin",
        encrypted_meta: data.encryptedMeta ?? null,
        encryption_mode: data.encryptionMode,
        is_bundle: data.isBundle,
        kdf_salt: data.kdfSalt ?? null,
        kdf_memory_kib: data.kdfMemoryKiB ?? null,
        kdf_iterations: data.kdfIterations ?? null,
        chunk_nonce_prefix: data.chunkNoncePrefix ?? null,
        chunk_size: data.chunkSize ?? null,
        auth_key_hash: data.authKeyHash?.toLowerCase() ?? null,
        storage_path: storageKey,
        storage_driver: storage.driver,
        size_bytes: data.sizeBytes,
        is_client_encrypted: true,
        max_downloads: data.maxDownloads ?? null,
        passcode_hash: passcodeHash,
        expires_at: expiresAt,
        status: "pending",
      },
    });

    res.status(201).json({
      token: drop.token,
      deleteToken,
      uploadUrl,
      sharePath: `/s/${drop.token}`,
      expiresAt: drop.expires_at,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/:token/complete", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const token = String(req.params.token);
    const deleteToken =
      (req.headers["x-delete-token"] as string | undefined) ||
      (typeof req.body?.deleteToken === "string" ? req.body.deleteToken : undefined);
    if (!deleteToken) {
      throw new AppError(400, "X-Delete-Token header or deleteToken body is required");
    }

    const drop = await prisma.drop.findUnique({ where: { token } });
    if (!drop) throw new AppError(404, "Drop not found");
    if (!timingSafeEqualHex(sha256Hex(deleteToken), drop.delete_token_hash)) {
      throw new AppError(403, "Invalid delete token");
    }
    if (drop.status !== "pending") {
      throw new AppError(409, "Drop is already finalized");
    }

    const storage = getStorageProvider();
    const actualSize = await storage.headObjectSize(drop.storage_path);
    if (actualSize === null) {
      throw new AppError(400, "Uploaded object not found in storage yet");
    }

    const updated = await prisma.drop.update({
      where: { id: drop.id },
      data: { status: "active", size_bytes: actualSize },
    });

    const verifyJob = await prisma.job.create({
      data: { dropId: updated.id, job_type: "verify_drop", status: "queued" },
    });
    const expireJob = await prisma.job.create({
      data: { dropId: updated.id, job_type: "expire_drop", status: "queued" },
    });
    const delayMs = updated.expires_at.getTime() - Date.now();

    await Promise.allSettled([
      enqueueVerifyDrop(updated.id, verifyJob.id),
      scheduleExpireDrop(updated.id, expireJob.id, delayMs),
      dispatchWebhooks("drop.created", {
        token: updated.token,
        size_bytes: updated.size_bytes,
        expires_at: updated.expires_at,
      }),
    ]);

    res.json({
      token: updated.token,
      status: updated.status,
      sizeBytes: updated.size_bytes,
      sharePath: `/s/${updated.token}`,
      expiresAt: updated.expires_at,
    });
  } catch (err) {
    next(err);
  }
});

// Upload encrypted ciphertext drop via streaming disk temp storage
router.post(
  "/",
  upload.single("file"),
  async (req: Request, res: Response, next: NextFunction) => {
    const tempPath = req.file?.path;
    try {
      const file = req.file;
      if (!file) {
        throw new AppError(400, "File is required");
      }

      const data = createDropSchema.parse(req.body);
      // Full zero-knowledge mode: omit plaintext filename when encryptedMeta is provided
      const originalFilename = data.encryptedMeta
        ? "encrypted.bin"
        : data.originalFilename || "encrypted.bin";

      const token = generateUrlToken(12);
      const deleteToken = generateUrlToken(18);
      const deleteTokenHash = sha256Hex(deleteToken);
      const passcodeHash = data.passcode ? await bcrypt.hash(data.passcode, 10) : null;
      const expiresAt = new Date(Date.now() + data.ttlMinutes * 60_000);

      const storage = getStorageProvider();
      const storageKey = `${token}.bin`;
      const storagePath = await storage.putFromPath(storageKey, file.path);

      const drop = await prisma.drop.create({
        data: {
          token,
          delete_token_hash: deleteTokenHash,
          original_filename: originalFilename,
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
          is_client_encrypted: data.isClientEncrypted,
          max_downloads: data.maxDownloads ?? null,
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
        scheduleExpireDrop(drop.id, expireJob.id, data.ttlMinutes * 60_000),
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
        encryptionMode: drop.encryption_mode,
        isBundle: drop.is_bundle,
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

router.get("/:token", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const drop = await prisma.drop.findUnique({
      where: { token: String(req.params.token) },
    });
    if (!drop) {
      throw new AppError(404, "Drop not found");
    }

    if (drop.status === "pending") {
      throw new AppError(409, "Drop upload is still pending");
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

    res.json(toPublicDrop(drop));
  } catch (err) {
    next(err);
  }
});

router.get("/:token/jobs", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const drop = await prisma.drop.findUnique({
      where: { token: String(req.params.token) },
      select: {
        token: true,
        status: true,
        jobs: {
          orderBy: { id: "asc" },
          select: {
            id: true,
            job_type: true,
            status: true,
            error_message: true,
            started_at: true,
            completed_at: true,
          },
        },
      },
    });
    if (!drop) {
      throw new AppError(404, "Drop not found");
    }
    res.json({ token: drop.token, dropStatus: drop.status, jobs: drop.jobs });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/:token/download",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const token = String(req.params.token);
      const drop = await prisma.drop.findUnique({ where: { token } });
      if (!drop) {
        throw new AppError(404, "Drop not found");
      }

      if (drop.status !== "active" || drop.expires_at.getTime() <= Date.now()) {
        throw new AppError(410, "Drop has expired or been removed");
      }

      if (drop.max_downloads !== null && drop.download_count >= drop.max_downloads) {
        throw new AppError(410, "Maximum download limit reached");
      }

      // Check passcode and optional HKDF auth key BEFORE consuming a download slot
      if (drop.passcode_hash) {
        const passcode = typeof req.body?.passcode === "string" ? req.body.passcode : "";
        if (!passcode || !(await bcrypt.compare(passcode, drop.passcode_hash))) {
          throw new AppError(401, "Invalid or missing passcode");
        }
      }

      if (drop.auth_key_hash) {
        const providedAuth =
          (req.headers["x-auth-key"] as string | undefined) ||
          (typeof req.body?.authKey === "string" ? req.body.authKey : "");
        if (
          !providedAuth ||
          !timingSafeEqualHex(sha256Hex(providedAuth), drop.auth_key_hash)
        ) {
          throw new AppError(403, "Invalid or missing download auth key");
        }
      }

      // Atomic conditional increment prevents concurrent burn-after-reading bypass
      const claimed = await prisma.$transaction(async (tx) => {
        const result = await tx.drop.updateMany({
          where: {
            id: drop.id,
            status: "active",
            expires_at: { gt: new Date() },
            ...(drop.max_downloads !== null
              ? { download_count: { lt: drop.max_downloads } }
              : {}),
          },
          data: {
            download_count: { increment: 1 },
          },
        });

        if (result.count === 0) return null;

        const updated = await tx.drop.findUniqueOrThrow({ where: { id: drop.id } });
        const willBurn =
          updated.max_downloads !== null && updated.download_count >= updated.max_downloads;

        if (willBurn) {
          await tx.drop.update({
            where: { id: drop.id },
            data: { status: "burned" },
          });
        }

        return { updated, willBurn };
      });

      if (!claimed) {
        throw new AppError(410, "Drop has expired or reached its download limit");
      }

      const storage = getStorageProvider();
      const stream = await storage.getObjectStream(drop.storage_path);

      let cleaned = false;
      const cleanupIfBurned = () => {
        if (!claimed.willBurn || cleaned) return;
        cleaned = true;
        void storage.deleteObject(drop.storage_path).catch(() => undefined);
      };

      res.on("finish", cleanupIfBurned);
      res.on("close", cleanupIfBurned);

      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${encodeURIComponent(drop.original_filename)}"`
      );
      res.setHeader("X-Original-Filename", encodeURIComponent(drop.original_filename));
      res.setHeader("X-Drop-Burned", claimed.willBurn ? "true" : "false");
      if (drop.sha256_hash) {
        res.setHeader("X-SHA256-Hash", drop.sha256_hash);
      }

      stream.on("error", (streamErr) => {
        console.error("Drop stream error:", streamErr);
        if (!res.headersSent) {
          next(new AppError(500, "Failed to stream drop"));
        } else {
          res.destroy(streamErr);
        }
      });

      stream.pipe(res);

      void dispatchWebhooks("drop.downloaded", {
        token: drop.token,
        download_count: claimed.updated.download_count,
        burned: claimed.willBurn,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.delete("/:token", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const deleteToken =
      (req.headers["x-delete-token"] as string | undefined) ||
      (typeof req.body?.deleteToken === "string" ? req.body.deleteToken : undefined);

    if (!deleteToken) {
      throw new AppError(400, "X-Delete-Token header or deleteToken body is required");
    }

    const drop = await prisma.drop.findUnique({
      where: { token: String(req.params.token) },
    });
    if (!drop) {
      throw new AppError(404, "Drop not found");
    }

    if (!timingSafeEqualHex(sha256Hex(deleteToken), drop.delete_token_hash)) {
      throw new AppError(403, "Invalid delete token");
    }

    const storage = getStorageProvider();
    await storage.deleteObject(drop.storage_path).catch(() => undefined);
    await prisma.drop.update({
      where: { id: drop.id },
      data: { status: "deleted" },
    });

    res.json({ deleted: true, token: drop.token });
  } catch (err) {
    next(err);
  }
});

export default router;
