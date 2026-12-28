import { Router, Request, Response, NextFunction } from "express";
import multer from "multer";
import * as fs from "fs";
import * as path from "path";
import { env } from "../../config/env";
import {
  decryptAgeBuffer,
  encryptAgeBuffer,
  generateAgeKeypair,
  generateUrlToken,
  sha256Hex,
} from "../../services/crypto";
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

router.post("/keypair", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const keypair = await generateAgeKeypair();
    res.status(201).json({
      format: "age-pq-hybrid",
      recipient: keypair.recipient,
      identity: keypair.identity,
    });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/encrypt",
  upload.single("file"),
  async (req: Request, res: Response, next: NextFunction) => {
    const tempPath = req.file?.path;
    try {
      const file = req.file;
      const password =
        typeof req.body?.password === "string" && req.body.password.length > 0
          ? req.body.password
          : undefined;
      const recipient =
        typeof req.body?.recipient === "string" && req.body.recipient.trim().length > 0
          ? req.body.recipient.trim()
          : undefined;
      const armor = req.body?.armor === "true" || req.body?.armor === true;

      if (!file) {
        throw new AppError(400, "File is required");
      }
      if (!password && !recipient) {
        throw new AppError(400, "Either password or recipient public key is required");
      }

      const plaintext = await fs.promises.readFile(file.path);
      const encrypted = await encryptAgeBuffer(plaintext, {
        password,
        recipient,
        armor,
      });

      res.setHeader(
        "Content-Type",
        armor ? "text/plain; charset=utf-8" : "application/octet-stream"
      );
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${encodeURIComponent(file.originalname)}.age"`
      );
      res.setHeader("X-SHA256-Plaintext", sha256Hex(plaintext));
      res.setHeader("X-Encryption-Format", "age");
      res.send(Buffer.from(encrypted));
    } catch (err) {
      next(err);
    } finally {
      if (tempPath) {
        await fs.promises.unlink(tempPath).catch(() => undefined);
      }
    }
  }
);

router.post(
  "/decrypt",
  upload.single("file"),
  async (req: Request, res: Response, next: NextFunction) => {
    const tempPath = req.file?.path;
    try {
      const file = req.file;
      const password =
        typeof req.body?.password === "string" && req.body.password.length > 0
          ? req.body.password
          : undefined;
      const identity =
        typeof req.body?.identity === "string" && req.body.identity.trim().length > 0
          ? req.body.identity.trim()
          : undefined;

      if (!file) {
        throw new AppError(400, "Encrypted .age file is required");
      }
      if (!password && !identity) {
        throw new AppError(400, "Either password or identity private key is required");
      }

      const ciphertext = await fs.promises.readFile(file.path);
      if (ciphertext.subarray(0, 4).toString("ascii") === "FSEC") {
        throw new AppError(
          400,
          "Legacy .fsec format is no longer supported; please use standard .age encryption"
        );
      }

      const decrypted = await decryptAgeBuffer(ciphertext, { password, identity });
      const outName = file.originalname.replace(/\.age$/i, "") || "decrypted.bin";

      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${encodeURIComponent(outName)}"`
      );
      res.send(Buffer.from(decrypted));
    } catch (err) {
      if (err instanceof AppError) {
        next(err);
        return;
      }
      next(
        new AppError(
          400,
          "Decryption failed: invalid password/identity or corrupted .age file"
        )
      );
    } finally {
      if (tempPath) {
        await fs.promises.unlink(tempPath).catch(() => undefined);
      }
    }
  }
);

export default router;
