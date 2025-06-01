import { describe, it, expect } from "vitest";
import request from "supertest";
import { app } from "../src/index";

describe("Stateless /api/v1/crypto endpoints", () => {
  it("encrypts and decrypts a file via REST API without login", async () => {
    const original = Buffer.from("Hello zero-signup File_secure!");

    const encRes = await request(app)
      .post("/api/v1/crypto/encrypt")
      .field("password", "super-secret-pass")
      .attach("file", original, "hello.txt");

    expect(encRes.status).toBe(200);
    expect(Buffer.isBuffer(encRes.body)).toBe(true);
    expect(encRes.body.subarray(0, 4).toString("ascii")).toBe("FSEC");

    const decRes = await request(app)
      .post("/api/v1/crypto/decrypt")
      .field("password", "super-secret-pass")
      .attach("file", encRes.body, "hello.txt.fsec");

    expect(decRes.status).toBe(200);
    expect(decRes.body.equals(original)).toBe(true);
  });

  it("returns 400 on wrong password during decrypt", async () => {
    const original = Buffer.from("Secret payload");
    const encRes = await request(app)
      .post("/api/v1/crypto/encrypt")
      .field("password", "correct")
      .attach("file", original, "secret.txt");

    const decRes = await request(app)
      .post("/api/v1/crypto/decrypt")
      .field("password", "wrong")
      .attach("file", encRes.body, "secret.txt.fsec");

    expect(decRes.status).toBe(400);
  });

  it("serves the zero-signup web UI at /", async () => {
    const res = await request(app).get("/");
    expect(res.status).toBe(200);
    expect(res.text).toContain("No Sign-In");
  });
});
