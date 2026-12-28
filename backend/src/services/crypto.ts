import * as crypto from "crypto";
import { argon2id } from "hash-wasm";

export const DEFAULT_CHUNK_SIZE = 1024 * 1024; // 1 MiB
export const GCM_NONCE_PREFIX_BYTES = 8;
export const GCM_IV_BYTES = 12;
export const GCM_TAG_BYTES = 16;

export const DEFAULT_ARGON2_MEMORY_KIB = 65536; // 64 MiB
export const DEFAULT_ARGON2_ITERATIONS = 3;
export const DEFAULT_ARGON2_PARALLELISM = 1;

export interface DropSubkeys {
  contentKey: Buffer;
  metaKey: Buffer;
  authKey: Buffer;
}

export interface DropMetadata {
  name: string;
  mime: string;
  size: number;
  isBundle: boolean;
  files?: Array<{ name: string; size: number }>;
  note?: string;
}

// Standard dynamic import (works natively in Vitest and Node 22 CommonJS require(esm))
let ageModulePromise: Promise<typeof import("age-encryption")> | null = null;
function loadAge(): Promise<typeof import("age-encryption")> {
  if (!ageModulePromise) {
    ageModulePromise = import("age-encryption");
  }
  return ageModulePromise;
}

/**
 * Generate a standard hybrid post-quantum `age` identity & recipient pair
 * (`AGE-SECRET-KEY-PQ-1...` / `age1pq1...`, ML-KEM-768 + X25519).
 */
export async function generateAgeKeypair(): Promise<{
  identity: string;
  recipient: string;
}> {
  const age = await loadAge();
  const identity = await age.generateIdentity();
  const recipient = await age.identityToRecipient(identity);
  return { identity, recipient };
}

/**
 * Encrypt plaintext bytes into the standard `.age` format (compatible with `age` CLI).
 */
export async function encryptAgeBuffer(
  plaintext: Uint8Array,
  options: { password?: string; recipient?: string; armor?: boolean }
): Promise<Uint8Array> {
  if (!options.password && !options.recipient) {
    throw new Error("Either password or recipient public key is required");
  }
  const age = await loadAge();
  const encrypter = new age.Encrypter();
  if (options.recipient) {
    encrypter.addRecipient(options.recipient);
  } else if (options.password) {
    encrypter.setPassphrase(options.password);
  }
  const ciphertext = await encrypter.encrypt(plaintext);
  if (options.armor) {
    return new TextEncoder().encode(age.armor.encode(ciphertext));
  }
  return ciphertext;
}

/**
 * Decrypt standard `.age` bytes back to plaintext (supports binary & armored `.age`).
 */
export async function decryptAgeBuffer(
  ageData: Uint8Array,
  options: { password?: string; identity?: string }
): Promise<Uint8Array> {
  if (!options.password && !options.identity) {
    throw new Error("Either password or identity private key is required");
  }
  const age = await loadAge();
  const decrypter = new age.Decrypter();
  if (options.identity) {
    decrypter.addIdentity(options.identity);
  } else if (options.password) {
    decrypter.addPassphrase(options.password);
  }

  let raw = ageData;
  const headerProbe = new TextDecoder("ascii", { fatal: false }).decode(
    ageData.subarray(0, 40)
  );
  if (headerProbe.includes("-----BEGIN AGE ENCRYPTED FILE-----")) {
    raw = age.armor.decode(new TextDecoder().decode(ageData));
  }
  return decrypter.decrypt(raw, "uint8array");
}

/**
 * Async Argon2id key derivation (non-blocking WASM, matches browser identically).
 */
export async function deriveArgon2Key(
  password: string,
  salt: Uint8Array,
  params?: { memoryKiB?: number; iterations?: number; parallelism?: number }
): Promise<Buffer> {
  const hash = await argon2id({
    password,
    salt,
    parallelism: params?.parallelism ?? DEFAULT_ARGON2_PARALLELISM,
    iterations: params?.iterations ?? DEFAULT_ARGON2_ITERATIONS,
    memorySize: params?.memoryKiB ?? DEFAULT_ARGON2_MEMORY_KIB,
    hashLength: 32,
    outputType: "binary",
  });
  return Buffer.from(hash);
}

/**
 * HKDF-SHA256 subkey splitting from a 32-byte master key.
 * Exact byte-for-byte match with browser SubtleCrypto HKDF.
 */
export function deriveDropSubkeys(masterKey: Uint8Array): DropSubkeys {
  const derive = (info: string) =>
    Buffer.from(
      crypto.hkdfSync("sha256", masterKey, Buffer.alloc(0), info, 32)
    );
  return {
    contentKey: derive("file-secure:v2:content"),
    metaKey: derive("file-secure:v2:meta"),
    authKey: derive("file-secure:v2:auth"),
  };
}

function buildChunkNonce(noncePrefix: Uint8Array, index: number): Buffer {
  const nonce = Buffer.alloc(GCM_IV_BYTES);
  nonce.set(noncePrefix.subarray(0, GCM_NONCE_PREFIX_BYTES), 0);
  nonce.writeUInt32BE(index, GCM_NONCE_PREFIX_BYTES);
  return nonce;
}

function buildChunkAad(index: number, isFinal: boolean): Buffer {
  const aad = Buffer.alloc(5);
  aad.writeUInt32BE(index, 0);
  aad[4] = isFinal ? 0x01 : 0x00;
  return aad;
}

export function encryptDropChunk(
  contentKey: Buffer,
  noncePrefix: Uint8Array,
  index: number,
  isFinal: boolean,
  plaintext: Uint8Array
): Buffer {
  const cipher = crypto.createCipheriv(
    "aes-256-gcm",
    contentKey,
    buildChunkNonce(noncePrefix, index)
  );
  cipher.setAAD(buildChunkAad(index, isFinal));
  const enc = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([enc, tag]);
}

export function decryptDropChunk(
  contentKey: Buffer,
  noncePrefix: Uint8Array,
  index: number,
  isFinal: boolean,
  encryptedWithTag: Uint8Array
): Buffer {
  if (encryptedWithTag.byteLength < GCM_TAG_BYTES) {
    throw new Error("Encrypted chunk too short");
  }
  const ciphertext = encryptedWithTag.subarray(
    0,
    encryptedWithTag.byteLength - GCM_TAG_BYTES
  );
  const tag = encryptedWithTag.subarray(
    encryptedWithTag.byteLength - GCM_TAG_BYTES
  );
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    contentKey,
    buildChunkNonce(noncePrefix, index)
  );
  decipher.setAAD(buildChunkAad(index, isFinal));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

/**
 * Encrypt chunked drop payload as length-prefixed GCM records:
 * [4B uint32BE len][ciphertext + 16B tag]...
 */
export function packEncryptedDrop(
  contentKey: Buffer,
  noncePrefix: Uint8Array,
  plaintext: Uint8Array,
  chunkSize = DEFAULT_CHUNK_SIZE
): Buffer {
  const chunks: Buffer[] = [];
  const total = Math.max(1, Math.ceil(plaintext.byteLength / chunkSize));
  for (let i = 0; i < total; i++) {
    const start = i * chunkSize;
    const end = Math.min(start + chunkSize, plaintext.byteLength);
    const slice = plaintext.subarray(start, end);
    const isFinal = i === total - 1;
    const sealed = encryptDropChunk(contentKey, noncePrefix, i, isFinal, slice);
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(sealed.byteLength, 0);
    chunks.push(lenBuf, sealed);
  }
  return Buffer.concat(chunks);
}

/**
 * Unpack & authenticate length-prefixed GCM records back to plaintext.
 */
export function unpackEncryptedDrop(
  contentKey: Buffer,
  noncePrefix: Uint8Array,
  packed: Uint8Array
): Buffer {
  const out: Buffer[] = [];
  let offset = 0;
  let index = 0;

  while (offset < packed.byteLength) {
    if (offset + 4 > packed.byteLength) {
      throw new Error("Truncated chunk length header");
    }
    const len = Buffer.from(
      packed.buffer,
      packed.byteOffset + offset,
      4
    ).readUInt32BE(0);
    offset += 4;
    if (offset + len > packed.byteLength) {
      throw new Error("Truncated encrypted chunk");
    }
    const isFinal = offset + len === packed.byteLength;
    const record = packed.subarray(offset, offset + len);
    out.push(decryptDropChunk(contentKey, noncePrefix, index, isFinal, record));
    offset += len;
    index++;
  }

  if (index === 0) {
    throw new Error("Empty encrypted drop");
  }
  return Buffer.concat(out);
}

export function encryptDropMetadata(metaKey: Buffer, meta: DropMetadata): string {
  const iv = crypto.randomBytes(GCM_IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", metaKey, iv);
  const json = Buffer.from(JSON.stringify(meta), "utf8");
  const enc = Buffer.concat([cipher.update(json), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, enc, tag]).toString("base64");
}

export function decryptDropMetadata(metaKey: Buffer, encoded: string): DropMetadata {
  const raw = Buffer.from(encoded, "base64");
  if (raw.byteLength < GCM_IV_BYTES + GCM_TAG_BYTES) {
    throw new Error("Invalid encrypted metadata");
  }
  const iv = raw.subarray(0, GCM_IV_BYTES);
  const ciphertext = raw.subarray(GCM_IV_BYTES, raw.byteLength - GCM_TAG_BYTES);
  const tag = raw.subarray(raw.byteLength - GCM_TAG_BYTES);
  const decipher = crypto.createDecipheriv("aes-256-gcm", metaKey, iv);
  decipher.setAuthTag(tag);
  const json = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString(
    "utf8"
  );
  return JSON.parse(json) as DropMetadata;
}

export function sha256Hex(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateUrlToken(bytes = 16): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function signWebhookPayload(secret: string, payload: string): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("hex");
}
