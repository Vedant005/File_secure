import * as crypto from "crypto";
import { env } from "../config/env";

const PREFIX = "enc:v1:";

function getMasterKey(): Buffer | null {
  const raw = env.ENCRYPTION_MASTER_KEY.trim();
  if (!raw) return null;
  if (!/^[0-9a-fA-F]{64}$/.test(raw)) {
    throw new Error("ENCRYPTION_MASTER_KEY must be a 64-character hex string (32 bytes)");
  }
  return Buffer.from(raw, "hex");
}

/**
 * Encrypts a small secret string (e.g. Webhook signing secret) at rest using AES-256-GCM
 * when ENCRYPTION_MASTER_KEY is configured. Returns plaintext unchanged when unset.
 */
export function encryptSecret(plaintext: string): string {
  const key = getMasterKey();
  if (!key) return plaintext;

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${Buffer.concat([iv, enc, tag]).toString("base64")}`;
}

export function decryptSecret(stored: string): string {
  if (!stored.startsWith(PREFIX)) return stored;
  const key = getMasterKey();
  if (!key) {
    throw new Error("ENCRYPTION_MASTER_KEY is required to decrypt stored secret");
  }

  const raw = Buffer.from(stored.slice(PREFIX.length), "base64");
  if (raw.byteLength < 12 + 16) {
    throw new Error("Corrupted encrypted secret");
  }
  const iv = raw.subarray(0, 12);
  const ciphertext = raw.subarray(12, raw.byteLength - 16);
  const tag = raw.subarray(raw.byteLength - 16);

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
