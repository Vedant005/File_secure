import * as crypto from "crypto";

export const FSEC_MAGIC = Buffer.from("FSEC", "ascii");
export const FSEC_VERSION = 1;
export const PBKDF2_ITERATIONS = 600_000;
export const SALT_LENGTH = 16;
export const IV_LENGTH = 12;
export const TAG_LENGTH = 16;
export const HEADER_LENGTH = 4 + 1 + 1 + SALT_LENGTH + IV_LENGTH; // 34 bytes

export enum FsecFlags {
  PasswordOnly = 0x01,
  KeyfileOnly = 0x02,
  PasswordAndKeyfile = 0x03,
}

/**
 * Derive a 256-bit AES key from optional password and/or keyfile bytes.
 * Matches the browser Web Crypto implementation byte-for-byte.
 */
export function deriveAesKey(
  salt: Buffer,
  password?: string,
  keyfile?: Buffer
): Buffer {
  let ikm: Buffer;
  if (password && keyfile && keyfile.length > 0) {
    const combined = Buffer.concat([Buffer.from(password, "utf8"), keyfile]);
    ikm = crypto.createHash("sha256").update(combined).digest();
  } else if (keyfile && keyfile.length > 0) {
    ikm = crypto.createHash("sha256").update(keyfile).digest();
  } else if (password) {
    ikm = Buffer.from(password, "utf8");
  } else {
    throw new Error("Either password or keyfile is required");
  }

  return crypto.pbkdf2Sync(ikm, salt, PBKDF2_ITERATIONS, 32, "sha256");
}

/**
 * Encrypt plaintext buffer into the .fsec v1 binary format.
 */
export function encryptFsecBuffer(
  plaintext: Buffer,
  options: { password?: string; keyfile?: Buffer }
): Buffer {
  const hasPassword = Boolean(options.password);
  const hasKeyfile = Boolean(options.keyfile && options.keyfile.length > 0);
  if (!hasPassword && !hasKeyfile) {
    throw new Error("Either password or keyfile is required");
  }

  const flags =
    hasPassword && hasKeyfile
      ? FsecFlags.PasswordAndKeyfile
      : hasKeyfile
      ? FsecFlags.KeyfileOnly
      : FsecFlags.PasswordOnly;

  const salt = crypto.randomBytes(SALT_LENGTH);
  const iv = crypto.randomBytes(IV_LENGTH);
  const key = deriveAesKey(salt, options.password, options.keyfile);

  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const header = Buffer.alloc(HEADER_LENGTH);
  FSEC_MAGIC.copy(header, 0);
  header[4] = FSEC_VERSION;
  header[5] = flags;
  salt.copy(header, 6);
  iv.copy(header, 6 + SALT_LENGTH);

  return Buffer.concat([header, encrypted, authTag]);
}

/**
 * Decrypt a .fsec v1 binary buffer back to plaintext.
 */
export function decryptFsecBuffer(
  fsecData: Buffer,
  options: { password?: string; keyfile?: Buffer }
): Buffer {
  if (fsecData.length < HEADER_LENGTH + TAG_LENGTH) {
    throw new Error("Invalid .fsec file: too short");
  }
  if (!fsecData.subarray(0, 4).equals(FSEC_MAGIC)) {
    throw new Error("Invalid .fsec file: bad magic header");
  }
  const version = fsecData[4];
  if (version !== FSEC_VERSION) {
    throw new Error(`Unsupported .fsec version: ${version}`);
  }

  const salt = fsecData.subarray(6, 6 + SALT_LENGTH);
  const iv = fsecData.subarray(6 + SALT_LENGTH, HEADER_LENGTH);
  const ciphertext = fsecData.subarray(HEADER_LENGTH, fsecData.length - TAG_LENGTH);
  const authTag = fsecData.subarray(fsecData.length - TAG_LENGTH);

  const key = deriveAesKey(salt, options.password, options.keyfile);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);

  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function sha256Hex(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

export function generateUrlToken(bytes = 16): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function signWebhookPayload(secret: string, payload: string): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("hex");
}
