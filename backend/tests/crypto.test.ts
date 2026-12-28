import { describe, it, expect } from "vitest";
import * as crypto from "crypto";
import {
  generateAgeKeypair,
  encryptAgeBuffer,
  decryptAgeBuffer,
  deriveArgon2Key,
  deriveDropSubkeys,
  packEncryptedDrop,
  unpackEncryptedDrop,
  encryptDropMetadata,
  decryptDropMetadata,
  sha256Hex,
  timingSafeEqualHex,
} from "../src/services/crypto";

describe("Standard age (.age) encryption + PQ hybrid keys", () => {
  const sample = new TextEncoder().encode("Sensitive document payload 123456!");

  it("encrypts and decrypts with passphrase (binary)", async () => {
    const encrypted = await encryptAgeBuffer(sample, {
      password: "correct-horse-battery-staple",
    });
    const decrypted = await decryptAgeBuffer(encrypted, {
      password: "correct-horse-battery-staple",
    });
    expect(Buffer.from(decrypted).equals(Buffer.from(sample))).toBe(true);
  });

  it("encrypts and decrypts with passphrase (armored)", async () => {
    const armored = await encryptAgeBuffer(sample, {
      password: "armored-secret-password",
      armor: true,
    });
    expect(new TextDecoder().decode(armored)).toContain(
      "-----BEGIN AGE ENCRYPTED FILE-----"
    );
    const decArmored = await decryptAgeBuffer(armored, {
      password: "armored-secret-password",
    });
    expect(Buffer.from(decArmored).equals(Buffer.from(sample))).toBe(true);
  });

  it("generates hybrid Post-Quantum identity (age1pq1...) and encrypts/decrypts", async () => {
    const { identity, recipient } = await generateAgeKeypair();
    expect(recipient.startsWith("age1pq1")).toBe(true);
    expect(identity.startsWith("AGE-SECRET-KEY-PQ-1")).toBe(true);

    const encrypted = await encryptAgeBuffer(sample, { recipient });
    const decrypted = await decryptAgeBuffer(encrypted, { identity });
    expect(Buffer.from(decrypted).equals(Buffer.from(sample))).toBe(true);

    await expect(
      decryptAgeBuffer(encrypted, { password: "wrong" })
    ).rejects.toThrow();
  });
});

describe("HKDF subkey splitting & chunked AES-256-GCM drops", () => {
  it("splits master key deterministically into distinct 32-byte subkeys", () => {
    const master = crypto.randomBytes(32);
    const keysA = deriveDropSubkeys(master);
    const keysB = deriveDropSubkeys(master);
    expect(keysA.contentKey.length).toBe(32);
    expect(keysA.metaKey.length).toBe(32);
    expect(keysA.authKey.length).toBe(32);
    expect(keysA.contentKey.equals(keysB.contentKey)).toBe(true);
    expect(keysA.contentKey.equals(keysA.metaKey)).toBe(false);
    expect(keysA.contentKey.equals(keysA.authKey)).toBe(false);
  });

  it("derives Argon2id key consistently", async () => {
    const salt = crypto.randomBytes(16);
    const k1 = await deriveArgon2Key("test-password", salt, {
      memoryKiB: 8192,
      iterations: 2,
      parallelism: 1,
    });
    const k2 = await deriveArgon2Key("test-password", salt, {
      memoryKiB: 8192,
      iterations: 2,
      parallelism: 1,
    });
    expect(k1.length).toBe(32);
    expect(k1.equals(k2)).toBe(true);
  });

  it("packs and unpacks multi-chunk drops and rejects tampering/reordering/truncation", () => {
    const master = crypto.randomBytes(32);
    const { contentKey, metaKey } = deriveDropSubkeys(master);
    const noncePrefix = crypto.randomBytes(8);
    // 2.5 chunks at 1024-byte chunk size
    const plaintext = crypto.randomBytes(2560);

    const packed = packEncryptedDrop(contentKey, noncePrefix, plaintext, 1024);
    const unpacked = unpackEncryptedDrop(contentKey, noncePrefix, packed);
    expect(unpacked.equals(plaintext)).toBe(true);

    // Tamper single byte
    const tampered = Buffer.from(packed);
    tampered[20] ^= 0xff;
    expect(() => unpackEncryptedDrop(contentKey, noncePrefix, tampered)).toThrow();

    // Truncate last chunk (fails isFinal AAD check!)
    const firstLen = packed.readUInt32BE(0);
    const truncated = packed.subarray(0, 4 + firstLen);
    expect(() => unpackEncryptedDrop(contentKey, noncePrefix, truncated)).toThrow();

    // Swap chunk 0 and chunk 1 (fails chunk index AAD check!)
    const secondLen = packed.readUInt32BE(4 + firstLen);
    const chunk0 = packed.subarray(0, 4 + firstLen);
    const chunk1 = packed.subarray(4 + firstLen, 4 + firstLen + 4 + secondLen);
    const rest = packed.subarray(4 + firstLen + 4 + secondLen);
    const swapped = Buffer.concat([chunk1, chunk0, rest]);
    expect(() => unpackEncryptedDrop(contentKey, noncePrefix, swapped)).toThrow();

    // Encrypted metadata envelope round-trip
    const meta = {
      name: "secret_report.pdf",
      mime: "application/pdf",
      size: plaintext.length,
      isBundle: false,
      note: "Do not forward",
    };
    const encMeta = encryptDropMetadata(metaKey, meta);
    expect(encMeta).not.toContain("secret_report.pdf");
    const decMeta = decryptDropMetadata(metaKey, encMeta);
    expect(decMeta).toEqual(meta);
  });

  it("compares SHA-256 hex digests in constant time", () => {
    const h = sha256Hex("hello");
    expect(timingSafeEqualHex(h, h)).toBe(true);
    expect(timingSafeEqualHex(h, sha256Hex("world"))).toBe(false);
    expect(timingSafeEqualHex(h, "abcd")).toBe(false);
  });
});
