import * as dns from "dns";
import * as net from "net";

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split(".").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // Link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // Multicast / reserved
  return false;
}

function isPrivateIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === "::" || normalized === "::1") return true;
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true; // ULA
  if (normalized.startsWith("fe8") || normalized.startsWith("fe9") || normalized.startsWith("fea") || normalized.startsWith("feb")) {
    return true; // Link-local fe80::/10
  }
  if (normalized.startsWith("ff")) return true; // Multicast
  const mappedIdx = normalized.lastIndexOf("::ffff:");
  if (mappedIdx !== -1) {
    const tail = normalized.slice(mappedIdx + 7);
    if (net.isIPv4(tail)) return isPrivateIPv4(tail);
  }
  return false;
}

export function isBlockedIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) return isPrivateIPv4(ip);
  if (family === 6) return isPrivateIPv6(ip);
  return true;
}

/**
 * Validates that a webhook URL is strictly http(s) and does not target localhost
 * or private/link-local/metadata IP ranges (including after DNS resolution).
 */
export async function validateWebhookUrl(
  rawUrl: string,
  options?: { resolveDns?: boolean }
): Promise<{ ok: true; url: URL } | { ok: false; reason: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: "Invalid URL format" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, reason: "Webhook URL must use http:// or https://" };
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return { ok: false, reason: "Webhook URL cannot target localhost or internal hostnames" };
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      return { ok: false, reason: "Webhook URL cannot target private or loopback IP addresses" };
    }
    return { ok: true, url: parsed };
  }

  if (options?.resolveDns !== false) {
    try {
      const addresses = await dns.promises.lookup(host, { all: true });
      if (addresses.length === 0) {
        return { ok: false, reason: "Webhook hostname could not be resolved" };
      }
      for (const addr of addresses) {
        if (isBlockedIp(addr.address)) {
          return {
            ok: false,
            reason: "Webhook hostname resolves to a blocked private/internal IP address",
          };
        }
      }
    } catch {
      return { ok: false, reason: "Webhook hostname failed DNS lookup" };
    }
  }

  return { ok: true, url: parsed };
}
