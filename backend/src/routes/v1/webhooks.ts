import { Router, Request, Response } from "express";
import { z } from "zod";
import { prisma } from "../../prisma";
import { generateUrlToken } from "../../services/crypto";

const router = Router();

const createWebhookSchema = z.object({
  url: z.string().url(),
  events: z
    .array(z.enum(["drop.created", "drop.verified", "drop.downloaded", "drop.expired"]))
    .min(1),
});

router.post("/", async (req: Request, res: Response) => {
  const parsed = createWebhookSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid webhook payload", details: parsed.error.flatten() });
    return;
  }

  const secret = generateUrlToken(24);
  const webhook = await prisma.webhook.create({
    data: {
      url: parsed.data.url,
      events: parsed.data.events,
      secret,
    },
  });

  res.status(201).json({
    id: webhook.id,
    url: webhook.url,
    events: webhook.events,
    secret: webhook.secret,
    createdAt: webhook.created_at,
  });
});

router.get("/", async (_req: Request, res: Response) => {
  const webhooks = await prisma.webhook.findMany({
    select: {
      id: true,
      url: true,
      events: true,
      is_active: true,
      created_at: true,
    },
    orderBy: { created_at: "desc" },
  });
  res.json({ webhooks });
});

router.delete("/:id", async (req: Request, res: Response) => {
  try {
    await prisma.webhook.delete({ where: { id: String(req.params.id) } });
    res.json({ deleted: true });
  } catch {
    res.status(404).json({ error: "Webhook not found" });
  }
});

export default router;
