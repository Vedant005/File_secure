import { Router } from "express";
import multer from "multer";
import * as fs from "fs";
import * as path from "path";
import { authenticateToken } from "../middleware/auth";
import { getFileStatus, uploadFile } from "../controller/files";

const router = Router();

// File uploading and handling routes

const uploadDir = path.resolve(__dirname, "../uploads");
fs.mkdirSync(uploadDir, { recursive: true });

const upload = multer({
  dest: uploadDir,
  limits: { fileSize: 10 * 1024 * 1024 },
});

router.post("/upload", authenticateToken, upload.single("file"), uploadFile);
router.get("/files/:id", authenticateToken, getFileStatus);

export default router;
