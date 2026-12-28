import { describe, it, expect } from "vitest";
import {
  generateSigningKeypair,
  signFileBytes,
  verifyFileSignature,
} from "../signing";

describe("Detached file signing (Ed25519 + Hybrid PQ ML-DSA-65)", () => {
  const payload = new TextEncoder().encode("Contract v3 final signed bytes");

  it("signs and verifies with classical Ed25519", async () => {
    const kp = await generateSigningKeypair("ed25519");
    const sig = await signFileBytes(payload, "contract.pdf", kp.secretKey);
    const ok = await verifyFileSignature(payload, sig, kp.publicKey);
    expect(ok.valid).toBe(true);

    const tampered = payload.slice();
    tampered[0] ^= 0xff;
    const bad = await verifyFileSignature(tampered, sig, kp.publicKey);
    expect(bad.valid).toBe(false);
  });

  it("signs and verifies with hybrid Post-Quantum Ed25519 + ML-DSA-65", async () => {
    const kp = await generateSigningKeypair("ed25519+ml-dsa-65");
    const other = await generateSigningKeypair("ed25519+ml-dsa-65");

    const sig = await signFileBytes(payload, "release.tar.gz", kp.secretKey);
    expect(sig.scheme).toBe("ed25519+ml-dsa-65");
    expect(sig.signatures.mlDsa65).toBeTruthy();

    const ok = await verifyFileSignature(payload, sig, kp.publicKey);
    expect(ok.valid).toBe(true);

    // Wrong pinned public key must fail
    const wrongKey = await verifyFileSignature(payload, sig, other.publicKey);
    expect(wrongKey.valid).toBe(false);

    // Corrupted ML-DSA-65 signature must fail
    const badSig = {
      ...sig,
      signatures: {
        ...sig.signatures,
        mlDsa65: sig.signatures.mlDsa65!.slice(0, -4) + "AAAA",
      },
    };
    const bad = await verifyFileSignature(payload, badSig, kp.publicKey);
    expect(bad.valid).toBe(false);
  });
});
