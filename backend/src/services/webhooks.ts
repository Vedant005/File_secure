import { prisma } from "../prisma";
import { signWebhookPayload } from "./crypto";

export type WebhookEvent = "drop.created" | "drop.verified" | "drop.downloaded" | "drop.expired";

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
    });

    if (hooks.length === 0) return;

    const body = JSON.stringify({
      event,
      timestamp: new Date().toISOString(),
      data,
    });

    await Promise.allSettled(
      hooks.map(async (hook) => {
        const signature = signWebhookPayload(hook.secret, body);
        await fetch(hook.url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-FileSecure-Event": event,
            "X-FileSecure-Signature": `sha256=${signature}`,
          },
          body,
          signal: AbortSignal.timeout(5000),
        });
      })
    );
  } catch (err) {
    console.error("Webhook dispatch error:", err);
  }
}
