import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "../../prisma";
import { generateUrlToken, sha256Hex } from "../../services/crypto";
import { adminAuth } from "../../middleware/adminAuth";
import { API_KEY_SCOPES } from "../../middleware/apiKeyAuth";
import { AppError } from "../../middleware/errorHandler";

const router = Router();

router.use(adminAuth);

const createApiKeySchema = z.object({
  name: z.string().trim().min(1).max(100),
  scopes: z.array(z.enum(API_KEY_SCOPES)).min(1),
});

router.post("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = createApiKeySchema.parse(req.body);
    const plaintextKey = `fsec_${generateUrlToken(24)}`;
    const keyPrefix = plaintextKey.slice(0, 12);
    const keyHash = sha256Hex(plaintextKey);

    const apiKey = await prisma.apiKey.create({
      data: {
        name: data.name,
        key_prefix: keyPrefix,
        key_hash: keyHash,
        scopes: data.scopes,
      },
      select: {
        id: true,
        name: true,
        key_prefix: true,
        scopes: true,
        created_at: true,
      },
    });

    res.status(201).json({
      ...apiKey,
      apiKey: plaintextKey,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const apiKeys = await prisma.apiKey.findMany({
      select: {
        id: true,
        name: true,
        key_prefix: true,
        scopes: true,
        last_used_at: true,
        revoked_at: true,
        created_at: true,
      },
      orderBy: { created_at: "desc" },
    });
    res.json({ apiKeys });
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params.id);
    const existing = await prisma.apiKey.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new AppError(404, "API key not found");

    await prisma.apiKey.update({
      where: { id },
      data: { revoked_at: new Date() },
    });

    res.json({ revoked: true, id });
  } catch (err) {
    next(err);
  }
});

export default router;
