import { base64ToBytes, bytesToBase64 } from "../format";
import { sha256Hex } from "./dropCrypto";

export type SigningScheme = "ed25519" | "ed25519+ml-dsa-65";

export interface SigningKeypair {
  scheme: SigningScheme;
  publicKey: string;
  secretKey: string;
}

export interface DetachedSignature {
  version: 1;
  scheme: SigningScheme;
  filename: string;
  sha256: string;
  signedAt: string;
  publicKey: string;
  signatures: {
    ed25519: string;
    mlDsa65?: string;
  };
}

function encodeJsonKey(obj: Record<string, string>): string {
  return bytesToBase64(new TextEncoder().encode(JSON.stringify(obj)));
}

function decodeJsonKey(b64: string): Record<string, string> {
  return JSON.parse(new TextDecoder().decode(base64ToBytes(b64)));
}

export async function generateSigningKeypair(
  scheme: SigningScheme = "ed25519+ml-dsa-65"
): Promise<SigningKeypair> {
  const { ed25519 } = await import("@noble/curves/ed25519.js");
  const ed = ed25519.keygen();

  if (scheme === "ed25519") {
    return {
      scheme,
      publicKey: `fs-pub-ed:${bytesToBase64(ed.publicKey)}`,
      secretKey: `fs-sec-ed:${bytesToBase64(ed.secretKey)}`,
    };
  }

  const { ml_dsa65 } = await import("@noble/post-quantum/ml-dsa.js");
  const pq = ml_dsa65.keygen();

  return {
    scheme,
    publicKey: `fs-pub-hyb:${encodeJsonKey({
      ed25519: bytesToBase64(ed.publicKey),
      mlDsa65: bytesToBase64(pq.publicKey),
    })}`,
    secretKey: `fs-sec-hyb:${encodeJsonKey({
      ed25519: bytesToBase64(ed.secretKey),
      mlDsa65: bytesToBase64(pq.secretKey),
    })}`,
  };
}

function buildSignableMessage(sha256: string, scheme: SigningScheme): Uint8Array {
  return new TextEncoder().encode(`file-secure-sig:v1:${scheme}:${sha256}`);
}

export async function signFileBytes(
  fileBytes: Uint8Array,
  filename: string,
  secretKeyStr: string
): Promise<DetachedSignature> {
  const { ed25519 } = await import("@noble/curves/ed25519.js");
  const digest = await sha256Hex(fileBytes);
  const trimmed = secretKeyStr.trim();

  if (trimmed.startsWith("fs-sec-ed:")) {
    const sk = base64ToBytes(trimmed.slice("fs-sec-ed:".length));
    const pk = ed25519.getPublicKey(sk);
    const msg = buildSignableMessage(digest, "ed25519");
    const sig = ed25519.sign(msg, sk);
    return {
      version: 1,
      scheme: "ed25519",
      filename,
      sha256: digest,
      signedAt: new Date().toISOString(),
      publicKey: `fs-pub-ed:${bytesToBase64(pk)}`,
      signatures: { ed25519: bytesToBase64(sig) },
    };
  }

  if (trimmed.startsWith("fs-sec-hyb:")) {
    const { ml_dsa65 } = await import("@noble/post-quantum/ml-dsa.js");
    const keys = decodeJsonKey(trimmed.slice("fs-sec-hyb:".length));
    const edSk = base64ToBytes(keys.ed25519);
    const pqSk = base64ToBytes(keys.mlDsa65);
    const edPk = ed25519.getPublicKey(edSk);
    const pqPk = ml_dsa65.getPublicKey(pqSk);
    const msg = buildSignableMessage(digest, "ed25519+ml-dsa-65");

    const edSig = ed25519.sign(msg, edSk);
    const pqSig = ml_dsa65.sign(msg, pqSk);

    return {
      version: 1,
      scheme: "ed25519+ml-dsa-65",
      filename,
      sha256: digest,
      signedAt: new Date().toISOString(),
      publicKey: `fs-pub-hyb:${encodeJsonKey({
        ed25519: bytesToBase64(edPk),
        mlDsa65: bytesToBase64(pqPk),
      })}`,
      signatures: {
        ed25519: bytesToBase64(edSig),
        mlDsa65: bytesToBase64(pqSig),
      },
    };
  }

  throw new Error("Invalid secret key format (expected fs-sec-ed:... or fs-sec-hyb:...)");
}

export async function verifyFileSignature(
  fileBytes: Uint8Array,
  sigDoc: DetachedSignature,
  expectedPublicKey?: string
): Promise<{ valid: boolean; reason?: string; computedSha256: string }> {
  const computedSha256 = await sha256Hex(fileBytes);
  if (computedSha256 !== sigDoc.sha256.toLowerCase()) {
    return {
      valid: false,
      reason: "File SHA-256 does not match signature digest (file was modified).",
      computedSha256,
    };
  }

  const pubKeyStr = (expectedPublicKey?.trim() || sigDoc.publicKey).trim();
  if (expectedPublicKey?.trim() && pubKeyStr !== sigDoc.publicKey) {
    return {
      valid: false,
      reason: "Signature public key does not match the expected sender public key.",
      computedSha256,
    };
  }

  const { ed25519 } = await import("@noble/curves/ed25519.js");
  const msg = buildSignableMessage(sigDoc.sha256, sigDoc.scheme);

  if (sigDoc.scheme === "ed25519") {
    if (!pubKeyStr.startsWith("fs-pub-ed:")) {
      return { valid: false, reason: "Invalid Ed25519 public key format.", computedSha256 };
    }
    const pk = base64ToBytes(pubKeyStr.slice("fs-pub-ed:".length));
    const sig = base64ToBytes(sigDoc.signatures.ed25519);
    const ok = ed25519.verify(sig, msg, pk);
    return ok ? { valid: true, computedSha256 } : { valid: false, reason: "Ed25519 signature invalid.", computedSha256 };
  }

  if (sigDoc.scheme === "ed25519+ml-dsa-65") {
    if (!pubKeyStr.startsWith("fs-pub-hyb:") || !sigDoc.signatures.mlDsa65) {
      return { valid: false, reason: "Invalid hybrid public key or missing ML-DSA-65 signature.", computedSha256 };
    }
    const { ml_dsa65 } = await import("@noble/post-quantum/ml-dsa.js");
    const keys = decodeJsonKey(pubKeyStr.slice("fs-pub-hyb:".length));
    const edOk = ed25519.verify(
      base64ToBytes(sigDoc.signatures.ed25519),
      msg,
      base64ToBytes(keys.ed25519)
    );
    const pqOk = ml_dsa65.verify(
      base64ToBytes(sigDoc.signatures.mlDsa65),
      msg,
      base64ToBytes(keys.mlDsa65)
    );
    if (!edOk) return { valid: false, reason: "Classical Ed25519 signature invalid.", computedSha256 };
    if (!pqOk) return { valid: false, reason: "Post-Quantum ML-DSA-65 signature invalid.", computedSha256 };
    return { valid: true, computedSha256 };
  }

  return { valid: false, reason: "Unsupported signature scheme.", computedSha256 };
}
