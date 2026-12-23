import { Router, Request, Response } from "express";
import multer from "multer";
import { env } from "../../config/env";
import { decryptFsecBuffer, encryptFsecBuffer, sha256Hex } from "../../services/crypto";

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_DROP_SIZE_MB * 1024 * 1024 },
});

router.post("/encrypt", upload.single("file"), (req: Request, res: Response) => {
  const file = req.file;
  const password = typeof req.body?.password === "string" ? req.body.password : undefined;

  if (!file) {
    res.status(400).json({ error: "File is required" });
    return;
  }
  if (!password || password.length < 1) {
    res.status(400).json({ error: "Password is required" });
    return;
  }

  const encrypted = encryptFsecBuffer(file.buffer, { password });
  res.setHeader("Content-Type", "application/octet-stream");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${encodeURIComponent(file.originalname)}.fsec"`
  );
  res.setHeader("X-SHA256-Plaintext", sha256Hex(file.buffer));
  res.send(encrypted);
});

router.post("/decrypt", upload.single("file"), (req: Request, res: Response) => {
  const file = req.file;
  const password = typeof req.body?.password === "string" ? req.body.password : undefined;

  if (!file) {
    res.status(400).json({ error: "Encrypted .fsec file is required" });
    return;
  }
  if (!password) {
    res.status(400).json({ error: "Password is required" });
    return;
  }

  try {
    const decrypted = decryptFsecBuffer(file.buffer, { password });
    const outName = file.originalname.replace(/\.fsec$/i, "") || "decrypted.bin";
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(outName)}"`);
    res.send(decrypted);
  } catch {
    res.status(400).json({ error: "Decryption failed: invalid password or corrupted .fsec file" });
  }
});

export default router;
