import { base64ToBytes, bytesToBase64, bytesToHex } from "../format";

export const DEFAULT_CHUNK_SIZE = 1024 * 1024; // 1 MiB
export const GCM_NONCE_PREFIX_BYTES = 8;
export const GCM_IV_BYTES = 12;
export const GCM_TAG_BYTES = 16;

export const DEFAULT_ARGON2_MEMORY_KIB = 65536; // 64 MiB
export const DEFAULT_ARGON2_ITERATIONS = 3;
export const DEFAULT_ARGON2_PARALLELISM = 1;

export interface DropMetadata {
  name: string;
  mime: string;
  size: number;
  isBundle: boolean;
  files?: Array<{ name: string; size: number }>;
  note?: string;
}

export interface DropSubkeys {
  contentKey: CryptoKey;
  metaKey: CryptoKey;
  authKeyHex: string;
  authKeyHash: string;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const buf = data instanceof Uint8Array ? toArrayBuffer(data) : data;
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return bytesToHex(new Uint8Array(digest));
}

export function generateMasterKey(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(32));
}

export function generateNoncePrefix(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(GCM_NONCE_PREFIX_BYTES));
}

export function generateSalt(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(16));
}

/**
 * Derive 32-byte master key from a user password using WASM Argon2id (lazy-loaded).
 */
export async function deriveArgon2Key(
  password: string,
  salt: Uint8Array,
  params?: { memoryKiB?: number; iterations?: number; parallelism?: number }
): Promise<Uint8Array> {
  const { argon2id } = await import("hash-wasm");
  return argon2id({
    password,
    salt,
    parallelism: params?.parallelism ?? DEFAULT_ARGON2_PARALLELISM,
    iterations: params?.iterations ?? DEFAULT_ARGON2_ITERATIONS,
    memorySize: params?.memoryKiB ?? DEFAULT_ARGON2_MEMORY_KIB,
    hashLength: 32,
    outputType: "binary",
  });
}

/**
 * HKDF-SHA256 subkey splitting from a 32-byte master key.
 * Exact byte-for-byte match with backend Node.js `crypto.hkdfSync`.
 */
export async function deriveDropSubkeys(masterKey: Uint8Array): Promise<DropSubkeys> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(masterKey),
    { name: "HKDF" },
    false,
    ["deriveBits", "deriveKey"]
  );

  const emptySalt = new Uint8Array(0);
  const [contentKey, metaKey, authBits] = await Promise.all([
    crypto.subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt: emptySalt, info: enc.encode("file-secure:v2:content") },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    ),
    crypto.subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt: emptySalt, info: enc.encode("file-secure:v2:meta") },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    ),
    crypto.subtle.deriveBits(
      { name: "HKDF", hash: "SHA-256", salt: emptySalt, info: enc.encode("file-secure:v2:auth") },
      baseKey,
      256
    ),
  ]);

  const authKeyHex = bytesToHex(new Uint8Array(authBits));
  const authKeyHash = await sha256Hex(enc.encode(authKeyHex));

  return { contentKey, metaKey, authKeyHex, authKeyHash };
}

function buildChunkNonce(noncePrefix: Uint8Array, index: number): Uint8Array {
  const nonce = new Uint8Array(GCM_IV_BYTES);
  nonce.set(noncePrefix.subarray(0, GCM_NONCE_PREFIX_BYTES), 0);
  new DataView(nonce.buffer).setUint32(GCM_NONCE_PREFIX_BYTES, index, false);
  return nonce;
}

function buildChunkAad(index: number, isFinal: boolean): Uint8Array {
  const aad = new Uint8Array(5);
  new DataView(aad.buffer).setUint32(0, index, false);
  aad[4] = isFinal ? 0x01 : 0x00;
  return aad;
}

/**
 * Encrypt plaintext bytes into length-prefixed 1 MiB AES-256-GCM records:
 * [4B uint32BE len][ciphertext + 16B tag]...
 */
export async function packEncryptedDrop(
  contentKey: CryptoKey,
  noncePrefix: Uint8Array,
  plaintext: Uint8Array,
  chunkSize = DEFAULT_CHUNK_SIZE,
  onProgress?: (percent: number, doneBytes: number, totalBytes: number) => void
): Promise<Uint8Array> {
  const totalChunks = Math.max(1, Math.ceil(plaintext.byteLength / chunkSize));
  const records: Uint8Array[] = [];
  let totalSize = 0;

  for (let i = 0; i < totalChunks; i++) {
    const start = i * chunkSize;
    const end = Math.min(start + chunkSize, plaintext.byteLength);
    const slice = plaintext.subarray(start, end);
    const isFinal = i === totalChunks - 1;

    const sealed = new Uint8Array(
      await crypto.subtle.encrypt(
        {
          name: "AES-GCM",
          iv: toArrayBuffer(buildChunkNonce(noncePrefix, i)),
          additionalData: toArrayBuffer(buildChunkAad(i, isFinal)),
        },
        contentKey,
        toArrayBuffer(slice)
      )
    );

    const record = new Uint8Array(4 + sealed.byteLength);
    new DataView(record.buffer).setUint32(0, sealed.byteLength, false);
    record.set(sealed, 4);
    records.push(record);
    totalSize += record.byteLength;

    onProgress?.(Math.round(((i + 1) / totalChunks) * 100), end, plaintext.byteLength);
  }

  const out = new Uint8Array(totalSize);
  let offset = 0;
  for (const r of records) {
    out.set(r, offset);
    offset += r.byteLength;
  }
  return out;
}

/**
 * Decrypt and authenticate length-prefixed AES-256-GCM records.
 */
export async function unpackEncryptedDrop(
  contentKey: CryptoKey,
  noncePrefix: Uint8Array,
  packed: Uint8Array,
  onProgress?: (percent: number, doneBytes: number, totalBytes: number) => void
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let offset = 0;
  let index = 0;
  let totalPlain = 0;

  while (offset < packed.byteLength) {
    if (offset + 4 > packed.byteLength) {
      throw new Error("Truncated chunk header");
    }
    const view = new DataView(packed.buffer, packed.byteOffset + offset, 4);
    const len = view.getUint32(0, false);
    offset += 4;
    if (offset + len > packed.byteLength) {
      throw new Error("Truncated encrypted chunk");
    }

    const isFinal = offset + len === packed.byteLength;
    const record = packed.subarray(offset, offset + len);
    const decrypted = new Uint8Array(
      await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: toArrayBuffer(buildChunkNonce(noncePrefix, index)),
          additionalData: toArrayBuffer(buildChunkAad(index, isFinal)),
        },
        contentKey,
        toArrayBuffer(record)
      )
    );

    chunks.push(decrypted);
    totalPlain += decrypted.byteLength;
    offset += len;
    index++;

    onProgress?.(
      Math.round((offset / packed.byteLength) * 100),
      offset,
      packed.byteLength
    );
  }

  if (index === 0) throw new Error("Empty encrypted drop");

  const out = new Uint8Array(totalPlain);
  let writeAt = 0;
  for (const c of chunks) {
    out.set(c, writeAt);
    writeAt += c.byteLength;
  }
  return out;
}

export async function encryptDropMetadata(
  metaKey: CryptoKey,
  meta: DropMetadata
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(GCM_IV_BYTES));
  const jsonBytes = new TextEncoder().encode(JSON.stringify(meta));
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: toArrayBuffer(iv) },
      metaKey,
      toArrayBuffer(jsonBytes)
    )
  );
  const out = new Uint8Array(iv.byteLength + sealed.byteLength);
  out.set(iv, 0);
  out.set(sealed, iv.byteLength);
  return bytesToBase64(out);
}

export async function decryptDropMetadata(
  metaKey: CryptoKey,
  encoded: string
): Promise<DropMetadata> {
  const raw = base64ToBytes(encoded);
  if (raw.byteLength < GCM_IV_BYTES + GCM_TAG_BYTES) {
    throw new Error("Invalid encrypted metadata");
  }
  const iv = raw.subarray(0, GCM_IV_BYTES);
  const sealed = raw.subarray(GCM_IV_BYTES);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv) },
    metaKey,
    toArrayBuffer(sealed)
  );
  return JSON.parse(new TextDecoder().decode(decrypted)) as DropMetadata;
}
