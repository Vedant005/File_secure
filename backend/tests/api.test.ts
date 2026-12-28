import { describe, it, expect } from "vitest";
import request from "supertest";
import { app } from "../src/index";

describe("Stateless /api/v1/crypto (.age) endpoints", () => {
  it("encrypts and decrypts a file with passphrase via standard .age", async () => {
    const original = Buffer.from("Hello zero-signup standard age File_secure!");

    const encRes = await request(app)
      .post("/api/v1/crypto/encrypt")
      .field("password", "super-secret-pass")
      .attach("file", original, "hello.txt");

    expect(encRes.status).toBe(200);
    expect(encRes.headers["x-encryption-format"]).toBe("age");
    expect(encRes.headers["x-sha256-plaintext"]).toBeTruthy();

    const decRes = await request(app)
      .post("/api/v1/crypto/decrypt")
      .field("password", "super-secret-pass")
      .attach("file", encRes.body, "hello.txt.age");

    expect(decRes.status).toBe(200);
    expect(decRes.body.equals(original)).toBe(true);
  });

  it("generates hybrid Post-Quantum keypair and encrypts/decrypts", async () => {
    const kpRes = await request(app).post("/api/v1/crypto/keypair");
    expect(kpRes.status).toBe(201);
    expect(kpRes.body.recipient).toMatch(/^age1pq1/);
    expect(kpRes.body.identity).toMatch(/^AGE-SECRET-KEY-PQ-1/);

    const original = Buffer.from("Quantum-resistant payload");
    const encRes = await request(app)
      .post("/api/v1/crypto/encrypt")
      .field("recipient", kpRes.body.recipient)
      .attach("file", original, "pq.txt");

    expect(encRes.status).toBe(200);

    const decRes = await request(app)
      .post("/api/v1/crypto/decrypt")
      .field("identity", kpRes.body.identity)
      .attach("file", encRes.body, "pq.txt.age");

    expect(decRes.status).toBe(200);
    expect(decRes.body.equals(original)).toBe(true);
  });

  it("rejects wrong password and legacy .fsec files with 400 JSON", async () => {
    const original = Buffer.from("Secret payload");
    const encRes = await request(app)
      .post("/api/v1/crypto/encrypt")
      .field("password", "correct")
      .attach("file", original, "secret.txt");

    const wrongRes = await request(app)
      .post("/api/v1/crypto/decrypt")
      .field("password", "wrong")
      .attach("file", encRes.body, "secret.txt.age");

    expect(wrongRes.status).toBe(400);
    expect(wrongRes.body.error).toBeTruthy();

    const legacyRes = await request(app)
      .post("/api/v1/crypto/decrypt")
      .field("password", "anything")
      .attach("file", Buffer.from("FSEC\x01fake-legacy-data"), "old.fsec");

    expect(legacyRes.status).toBe(400);
    expect(legacyRes.body.error).toContain("Legacy .fsec format is no longer supported");
  });

  it("returns 400 JSON for malformed JSON payloads", async () => {
    const res = await request(app)
      .post("/api/v1/webhooks")
      .set("Content-Type", "application/json")
      .send("{invalid-json");

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Invalid JSON payload");
  });
});
