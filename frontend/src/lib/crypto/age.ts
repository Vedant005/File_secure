import { bytesToHex } from "../format";

/**
 * Derive a deterministic passphrase string when combining optional password + keyfile bytes (2FA).
 * Keeps output strictly compatible with the standard `.age` passphrase mode and official `age` CLI
 * when using password only.
 */
async function resolvePassphrase(
  password?: string,
  keyfileBytes?: Uint8Array | null
): Promise<string | undefined> {
  const hasPw = Boolean(password && password.length > 0);
  const hasKf = Boolean(keyfileBytes && keyfileBytes.byteLength > 0);
  if (!hasPw && !hasKf) return undefined;
  if (hasPw && !hasKf) return password;

  const enc = new TextEncoder();
  const pwBytes = hasPw ? enc.encode(password!) : new Uint8Array(0);
  const combined = new Uint8Array(pwBytes.byteLength + keyfileBytes!.byteLength);
  combined.set(pwBytes, 0);
  combined.set(keyfileBytes!, pwBytes.byteLength);
  const copy = new Uint8Array(combined.byteLength);
  copy.set(combined);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return `fs-kf:${bytesToHex(new Uint8Array(digest))}`;
}

/**
 * Generate a standard hybrid Post-Quantum `age` keypair (`age1pq1...` / `AGE-SECRET-KEY-PQ-1...`).
 */
export async function generateAgeKeypair(): Promise<{
  identity: string;
  recipient: string;
}> {
  const age = await import("age-encryption");
  const identity = await age.generateIdentity();
  const recipient = await age.identityToRecipient(identity);
  return { identity, recipient };
}

export async function encryptWithAge(
  plaintext: Uint8Array,
  options: {
    password?: string;
    keyfileBytes?: Uint8Array | null;
    recipient?: string;
    armor?: boolean;
  }
): Promise<Uint8Array> {
  const age = await import("age-encryption");
  const encrypter = new age.Encrypter();

  if (options.recipient && options.recipient.trim()) {
    encrypter.addRecipient(options.recipient.trim());
  } else {
    const passphrase = await resolvePassphrase(options.password, options.keyfileBytes);
    if (!passphrase) {
      throw new Error("Provide a password, a keyfile, or a recipient public key.");
    }
    encrypter.setPassphrase(passphrase);
  }

  const ciphertext = await encrypter.encrypt(plaintext);
  if (options.armor) {
    return new TextEncoder().encode(age.armor.encode(ciphertext));
  }
  return ciphertext;
}

export async function decryptWithAge(
  input: Uint8Array,
  options: {
    password?: string;
    keyfileBytes?: Uint8Array | null;
    identity?: string;
  }
): Promise<Uint8Array> {
  const age = await import("age-encryption");
  const decrypter = new age.Decrypter();

  if (options.identity && options.identity.trim()) {
    decrypter.addIdentity(options.identity.trim());
  } else {
    const passphrase = await resolvePassphrase(options.password, options.keyfileBytes);
    if (!passphrase) {
      throw new Error("Provide a password, a keyfile, or a private identity key.");
    }
    decrypter.addPassphrase(passphrase);
  }

  const probe = new TextDecoder("ascii", { fatal: false }).decode(input.subarray(0, 48));
  if (probe.startsWith("FSEC")) {
    throw new Error(
      "Legacy .fsec files are no longer supported. Please encrypt new files using standard .age."
    );
  }

  const raw = probe.includes("-----BEGIN AGE ENCRYPTED FILE-----")
    ? age.armor.decode(new TextDecoder().decode(input))
    : input;

  return decrypter.decrypt(raw, "uint8array");
}
