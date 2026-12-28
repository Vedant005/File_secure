import { base64UrlToBytes, bytesToBase64Url } from "../format";

/**
 * Shamir's Secret Sharing over GF(2^8) using AES irreducible polynomial x^8 + x^4 + x^3 + x + 1 (0x11b).
 * Produces self-describing printable shares: FSS1:<threshold>:<xIndex>:<base64urlData>:<crc16hex>
 */

const EXP_TABLE = new Uint8Array(512);
const LOG_TABLE = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP_TABLE[i] = x;
    LOG_TABLE[x] = i;
    // Multiply by generator 0x03 in GF(2^8) mod 0x11b
    const x2 = (x << 1) ^ (x & 0x80 ? 0x11b : 0);
    x = x2 ^ x;
  }
  for (let i = 255; i < 512; i++) {
    EXP_TABLE[i] = EXP_TABLE[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP_TABLE[LOG_TABLE[a] + LOG_TABLE[b]];
}

function gfInv(a: number): number {
  if (a === 0) throw new Error("Division by zero in GF(2^8)");
  return EXP_TABLE[255 - LOG_TABLE[a]];
}

function gfDiv(a: number, b: number): number {
  if (a === 0) return 0;
  return gfMul(a, gfInv(b));
}

function evalPolynomial(coeffs: Uint8Array, x: number): number {
  let result = 0;
  for (let i = coeffs.length - 1; i >= 0; i--) {
    result = gfMul(result, x) ^ coeffs[i];
  }
  return result;
}

function lagrangeInterpolateAtZero(xs: Uint8Array, ys: Uint8Array): number {
  let secret = 0;
  const k = xs.length;
  for (let i = 0; i < k; i++) {
    let num = 1;
    let den = 1;
    for (let j = 0; j < k; j++) {
      if (i === j) continue;
      num = gfMul(num, xs[j]);
      den = gfMul(den, xs[i] ^ xs[j]);
    }
    const basis = gfDiv(num, den);
    secret ^= gfMul(ys[i], basis);
  }
  return secret;
}

function crc16Hex(text: string): string {
  let crc = 0xffff;
  for (let i = 0; i < text.length; i++) {
    crc ^= text.charCodeAt(i);
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
    }
  }
  return (crc & 0xffff).toString(16).padStart(4, "0");
}

export function splitSecret(
  secret: Uint8Array,
  totalShares: number,
  threshold: number
): string[] {
  if (secret.byteLength === 0) throw new Error("Secret cannot be empty");
  if (!Number.isInteger(threshold) || !Number.isInteger(totalShares)) {
    throw new Error("Threshold and total shares must be integers");
  }
  if (threshold < 2 || threshold > 255) {
    throw new Error("Threshold must be between 2 and 255");
  }
  if (totalShares < threshold || totalShares > 255) {
    throw new Error("Total shares must be between threshold and 255");
  }

  const shareBytes: Uint8Array[] = Array.from(
    { length: totalShares },
    () => new Uint8Array(secret.byteLength)
  );
  const coeffs = new Uint8Array(threshold);

  for (let byteIdx = 0; byteIdx < secret.byteLength; byteIdx++) {
    coeffs[0] = secret[byteIdx];
    crypto.getRandomValues(coeffs.subarray(1));
    for (let shareIdx = 0; shareIdx < totalShares; shareIdx++) {
      shareBytes[shareIdx][byteIdx] = evalPolynomial(coeffs, shareIdx + 1);
    }
  }

  return shareBytes.map((bytes, i) => {
    const body = `FSS1:${threshold}:${i + 1}:${bytesToBase64Url(bytes)}`;
    return `${body}:${crc16Hex(body)}`;
  });
}

export function combineShares(rawShares: string[]): Uint8Array {
  const cleaned = rawShares.map((s) => s.trim()).filter(Boolean);
  if (cleaned.length < 2) {
    throw new Error("Provide at least 2 shares to recover the secret");
  }

  const parsed = cleaned.map((share) => {
    const parts = share.split(":");
    if (parts.length !== 5 || parts[0] !== "FSS1") {
      throw new Error("Invalid share format (expected FSS1:...)");
    }
    const body = parts.slice(0, 4).join(":");
    if (crc16Hex(body) !== parts[4].toLowerCase()) {
      throw new Error("Share checksum mismatch — check for typos");
    }
    const threshold = Number(parts[1]);
    const x = Number(parts[2]);
    if (!Number.isInteger(x) || x < 1 || x > 255) {
      throw new Error("Invalid share index");
    }
    return { threshold, x, data: base64UrlToBytes(parts[3]) };
  });

  const required = parsed[0].threshold;
  const length = parsed[0].data.byteLength;
  const seenX = new Set<number>();

  for (const p of parsed) {
    if (p.threshold !== required) {
      throw new Error("Shares do not share the same threshold");
    }
    if (p.data.byteLength !== length) {
      throw new Error("Shares have mismatched lengths");
    }
    if (seenX.has(p.x)) {
      throw new Error(`Duplicate share index #${p.x}`);
    }
    seenX.add(p.x);
  }

  if (parsed.length < required) {
    throw new Error(`Need at least ${required} shares, got ${parsed.length}`);
  }

  const subset = parsed.slice(0, required);
  const xs = new Uint8Array(subset.map((s) => s.x));
  const ys = new Uint8Array(required);
  const recovered = new Uint8Array(length);

  for (let byteIdx = 0; byteIdx < length; byteIdx++) {
    for (let i = 0; i < required; i++) {
      ys[i] = subset[i].data[byteIdx];
    }
    recovered[byteIdx] = lagrangeInterpolateAtZero(xs, ys);
  }

  return recovered;
}
