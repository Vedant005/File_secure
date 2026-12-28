import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "../../prisma";
import { generateUrlToken } from "../../services/crypto";
import { encryptSecret } from "../../services/secretBox";
import { validateWebhookUrl } from "../../services/ssrf";
import { deliverWebhookAttempt } from "../../services/webhooks";
import { requireApiKeyOrAdmin } from "../../middleware/apiKeyAuth";
import { AppError } from "../../middleware/errorHandler";

const router = Router();

router.use(requireApiKeyOrAdmin("webhooks:manage"));

const createWebhookSchema = z.object({
  url: z.string().url().max(2048),
  events: z
    .array(
      z.enum([
        "drop.created",
        "drop.verified",
        "drop.downloaded",
        "drop.expired",
        "webhook.test",
      ])
    )
    .min(1),
});

router.post("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = createWebhookSchema.parse(req.body);
    const check = await validateWebhookUrl(data.url);
    if (!check.ok) {
      throw new AppError(400, check.reason);
    }

    const secret = generateUrlToken(24);
    const encryptedSecret = encryptSecret(secret);

    const webhook = await prisma.webhook.create({
      data: {
        url: check.url.toString(),
        events: data.events,
        secret: encryptedSecret,
      },
      select: {
        id: true,
        url: true,
        events: true,
        is_active: true,
        created_at: true,
      },
    });

    res.status(201).json({
      id: webhook.id,
      url: webhook.url,
      events: webhook.events,
      isActive: webhook.is_active,
      secret, // Shown once on creation
      createdAt: webhook.created_at,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const webhooks = await prisma.webhook.findMany({
      select: {
        id: true,
        url: true,
        events: true,
        is_active: true,
        created_at: true,
        _count: { select: { deliveries: true } },
      },
      orderBy: { created_at: "desc" },
    });
    res.json({ webhooks });
  } catch (err) {
    next(err);
  }
});

router.get("/:id/deliveries", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const webhookId = String(req.params.id);
    const exists = await prisma.webhook.findUnique({
      where: { id: webhookId },
      select: { id: true },
    });
    if (!exists) throw new AppError(404, "Webhook not found");

    const deliveries = await prisma.webhookDelivery.findMany({
      where: { webhookId },
      orderBy: { created_at: "desc" },
      take: 50,
      select: {
        id: true,
        event: true,
        status: true,
        status_code: true,
        attempt: true,
        error_message: true,
        created_at: true,
        delivered_at: true,
      },
    });

    res.json({ deliveries });
  } catch (err) {
    next(err);
  }
});

router.post("/:id/test", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const webhookId = String(req.params.id);
    const webhook = await prisma.webhook.findUnique({
      where: { id: webhookId },
      select: { id: true, is_active: true },
    });
    if (!webhook) throw new AppError(404, "Webhook not found");

    const payload = JSON.stringify({
      event: "webhook.test",
      timestamp: new Date().toISOString(),
      data: { message: "File_secure webhook test delivery" },
    });

    const delivery = await prisma.webhookDelivery.create({
      data: {
        webhookId: webhook.id,
        event: "webhook.test",
        status: "pending",
        payload,
      },
    });

    try {
      await deliverWebhookAttempt(delivery.id);
      const updated = await prisma.webhookDelivery.findUnique({
        where: { id: delivery.id },
        select: {
          id: true,
          status: true,
          status_code: true,
          attempt: true,
          delivered_at: true,
        },
      });
      res.json({ ok: true, delivery: updated });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : "Test delivery failed",
        deliveryId: delivery.id,
      });
    }
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    await prisma.webhook.delete({ where: { id: String(req.params.id) } });
    res.json({ deleted: true });
  } catch {
    next(new AppError(404, "Webhook not found"));
  }
});

export default router;
