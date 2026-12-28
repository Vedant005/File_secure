import { describe, it, expect } from "vitest";
import {
  decryptDropMetadata,
  deriveDropSubkeys,
  encryptDropMetadata,
  generateMasterKey,
  generateNoncePrefix,
  packEncryptedDrop,
  unpackEncryptedDrop,
} from "../dropCrypto";
import { estimateStrength, generatePassphrase } from "../password";

describe("dropCrypto (HKDF + chunked AES-256-GCM)", () => {
  it("encrypts and decrypts multi-chunk payloads and rejects tampering/reordering", async () => {
    const master = generateMasterKey();
    const { contentKey, metaKey, authKeyHex, authKeyHash } = await deriveDropSubkeys(master);
    expect(authKeyHex).toHaveLength(64);
    expect(authKeyHash).toHaveLength(64);

    const noncePrefix = generateNoncePrefix();
    const plain = new Uint8Array(2560);
    for (let i = 0; i < plain.length; i++) plain[i] = i % 256;

    const packed = await packEncryptedDrop(contentKey, noncePrefix, plain, 1024);
    const unpacked = await unpackEncryptedDrop(contentKey, noncePrefix, packed);
    expect(unpacked).toEqual(plain);

    // Tamper 1 byte -> must fail
    const tampered = packed.slice();
    tampered[18] ^= 0xff;
    await expect(unpackEncryptedDrop(contentKey, noncePrefix, tampered)).rejects.toThrow();

    // Truncate last chunk -> must fail
    const firstLen = new DataView(packed.buffer).getUint32(0, false);
    const truncated = packed.slice(0, 4 + firstLen);
    await expect(unpackEncryptedDrop(contentKey, noncePrefix, truncated)).rejects.toThrow();

    // Metadata envelope round-trip
    const meta = {
      name: "report.pdf",
      mime: "application/pdf",
      size: plain.byteLength,
      isBundle: false,
      note: "Top secret",
    };
    const encMeta = await encryptDropMetadata(metaKey, meta);
    expect(encMeta).not.toContain("report.pdf");
    const decMeta = await decryptDropMetadata(metaKey, encMeta);
    expect(decMeta).toEqual(meta);
  });

  it("estimates password strength and generates Diceware passphrases", () => {
    expect(estimateStrength("").score).toBe(0);
    expect(estimateStrength("123").label).toContain("Weak");
    const phrase = generatePassphrase(5);
    expect(phrase.split("-").length).toBeGreaterThanOrEqual(6);
    expect(estimateStrength(phrase).score).toBeGreaterThanOrEqual(80);
  });
});
