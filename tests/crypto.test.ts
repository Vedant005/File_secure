import { describe, it, expect } from "vitest";
import {
  encryptFsecBuffer,
  decryptFsecBuffer,
  FSEC_MAGIC,
  FsecFlags,
} from "../src/services/crypto";

describe(".fsec v1 crypto compatibility", () => {
  const sample = Buffer.from("Sensitive document contents 1234567890!", "utf8");

  it("encrypts and decrypts with password only", () => {
    const encrypted = encryptFsecBuffer(sample, { password: "correct-horse-battery" });
    expect(encrypted.subarray(0, 4).equals(FSEC_MAGIC)).toBe(true);
    expect(encrypted[5]).toBe(FsecFlags.PasswordOnly);

    const decrypted = decryptFsecBuffer(encrypted, { password: "correct-horse-battery" });
    expect(decrypted.equals(sample)).toBe(true);
  });

  it("encrypts and decrypts with keyfile only", () => {
    const keyfile = Buffer.from("random-binary-keyfile-material-32bytes");
    const encrypted = encryptFsecBuffer(sample, { keyfile });
    expect(encrypted[5]).toBe(FsecFlags.KeyfileOnly);

    const decrypted = decryptFsecBuffer(encrypted, { keyfile });
    expect(decrypted.equals(sample)).toBe(true);
  });

  it("encrypts and decrypts with password + keyfile (2FA)", () => {
    const keyfile = Buffer.from("2fa-keyfile-bytes");
    const encrypted = encryptFsecBuffer(sample, { password: "my-secret-password", keyfile });
    expect(encrypted[5]).toBe(FsecFlags.PasswordAndKeyfile);

    const decrypted = decryptFsecBuffer(encrypted, { password: "my-secret-password", keyfile });
    expect(decrypted.equals(sample)).toBe(true);

    expect(() =>
      decryptFsecBuffer(encrypted, { password: "my-secret-password" })
    ).toThrow();
  });

  it("rejects wrong password and tampered ciphertext", () => {
    const encrypted = encryptFsecBuffer(sample, { password: "right-password" });
    expect(() => decryptFsecBuffer(encrypted, { password: "wrong-password" })).toThrow();

    const tampered = Buffer.from(encrypted);
    tampered[tampered.length - 1] ^= 0xff;
    expect(() => decryptFsecBuffer(tampered, { password: "right-password" })).toThrow();
  });
});
