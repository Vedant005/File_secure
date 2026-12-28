import { prisma } from "../prisma";
import { enqueueWebhookDelivery } from "../jobs/queue";
import { signWebhookPayload } from "./crypto";
import { decryptSecret } from "./secretBox";
import { validateWebhookUrl } from "./ssrf";

export type WebhookEvent =
  | "drop.created"
  | "drop.verified"
  | "drop.downloaded"
  | "drop.expired"
  | "webhook.test";

/**
 * Executes one HTTP delivery attempt for a WebhookDelivery row, recording status code,
 * attempt count, and errors. Rethrows on failure so BullMQ schedules exponential retry.
 */
export async function deliverWebhookAttempt(deliveryId: number): Promise<void> {
  const delivery = await prisma.webhookDelivery.findUnique({
    where: { id: deliveryId },
    include: { webhook: true },
  });
  if (!delivery || !delivery.webhook.is_active) return;

  const urlCheck = await validateWebhookUrl(delivery.webhook.url);
  if (!urlCheck.ok) {
    await prisma.webhookDelivery.update({
      where: { id: delivery.id },
      data: {
        status: "failed",
        attempt: { increment: 1 },
        error_message: `SSRF blocked: ${urlCheck.reason}`,
      },
    });
    return;
  }

  try {
    const secret = decryptSecret(delivery.webhook.secret);
    const signature = signWebhookPayload(secret, delivery.payload);

    const res = await fetch(urlCheck.url.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-FileSecure-Event": delivery.event,
        "X-FileSecure-Delivery": String(delivery.id),
        "X-FileSecure-Signature": `sha256=${signature}`,
      },
      body: delivery.payload,
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });

    if (res.ok) {
      await prisma.webhookDelivery.update({
        where: { id: delivery.id },
        data: {
          status: "delivered",
          status_code: res.status,
          attempt: { increment: 1 },
          error_message: null,
          delivered_at: new Date(),
        },
      });
      return;
    }

    const msg = `HTTP ${res.status}`;
    const err = new Error(msg) as Error & { statusCode?: number };
    err.statusCode = res.status;
    throw err;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Delivery failed";
    const statusCode =
      err instanceof Error && "statusCode" in err
        ? (err as { statusCode?: number }).statusCode
        : undefined;
    await prisma.webhookDelivery.update({
      where: { id: delivery.id },
      data: {
        status: "failed",
        ...(statusCode !== undefined ? { status_code: statusCode } : {}),
        attempt: { increment: 1 },
        error_message: message,
      },
    });
    throw err;
  }
}

export async function dispatchWebhooks(
  event: WebhookEvent,
  data: Record<string, unknown>
): Promise<void> {
  try {
    const hooks = await prisma.webhook.findMany({
      where: {
        is_active: true,
        events: { has: event },
      },
      select: { id: true },
    });

    if (hooks.length === 0) return;

    const payload = JSON.stringify({
      event,
      timestamp: new Date().toISOString(),
      data,
    });

    await Promise.allSettled(
      hooks.map(async (hook) => {
        const delivery = await prisma.webhookDelivery.create({
          data: {
            webhookId: hook.id,
            event,
            status: "pending",
            payload,
          },
        });
        await enqueueWebhookDelivery(delivery.id);
      })
    );
  } catch (err) {
    console.error("Webhook dispatch error:", err);
  }
}
