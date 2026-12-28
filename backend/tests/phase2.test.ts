import { describe, it, expect, beforeEach, afterEach } from "vitest";
import request from "supertest";
import { validateWebhookUrl, isBlockedIp } from "../src/services/ssrf";
import { encryptSecret, decryptSecret } from "../src/services/secretBox";
import { env } from "../src/config/env";
import { app } from "../src/index";

describe("Phase 2 SSRF protection", () => {
  it("blocks private, loopback, link-local, metadata, and non-HTTP URLs", async () => {
    expect(isBlockedIp("127.0.0.1")).toBe(true);
    expect(isBlockedIp("10.0.0.5")).toBe(true);
    expect(isBlockedIp("169.254.169.254")).toBe(true);
    expect(isBlockedIp("172.16.0.1")).toBe(true);
    expect(isBlockedIp("192.168.1.10")).toBe(true);
    expect(isBlockedIp("::1")).toBe(true);
    expect(isBlockedIp("fe80::1")).toBe(true);
    expect(isBlockedIp("8.8.8.8")).toBe(false);

    for (const bad of [
      "ftp://example.com/hook",
      "file:///etc/passwd",
      "http://localhost:3000/internal",
      "http://127.0.0.1:8080/admin",
      "http://169.254.169.254/latest/meta-data/",
      "http://10.0.0.1/hook",
      "http://192.168.1.1/hook",
      "http://[::1]/hook",
    ]) {
      const res = await validateWebhookUrl(bad, { resolveDns: false });
      expect(res.ok).toBe(false);
    }

    const okRes = await validateWebhookUrl("https://93.184.216.34/webhook", {
      resolveDns: false,
    });
    expect(okRes.ok).toBe(true);
  });
});

describe("Phase 2 secretBox encryption at rest", () => {
  let prevKey: string;
  beforeEach(() => {
    prevKey = env.ENCRYPTION_MASTER_KEY;
  });
  afterEach(() => {
    env.ENCRYPTION_MASTER_KEY = prevKey;
  });

  it("encrypts and decrypts webhook secrets when ENCRYPTION_MASTER_KEY is set", () => {
    env.ENCRYPTION_MASTER_KEY = "0123456789abcdef".repeat(4);
    const plain = "whsec_super_secret_signing_value";
    const stored = encryptSecret(plain);
    expect(stored.startsWith("enc:v1:")).toBe(true);
    expect(stored).not.toContain(plain);
    expect(decryptSecret(stored)).toBe(plain);
  });

  it("passes through plaintext when ENCRYPTION_MASTER_KEY is empty", () => {
    env.ENCRYPTION_MASTER_KEY = "";
    expect(encryptSecret("plain-dev-secret")).toBe("plain-dev-secret");
    expect(decryptSecret("plain-dev-secret")).toBe("plain-dev-secret");
  });
});

describe("Phase 2 adminAuth & request validation", () => {
  let prevToken: string;
  beforeEach(() => {
    prevToken = env.ADMIN_TOKEN;
  });
  afterEach(() => {
    env.ADMIN_TOKEN = prevToken;
  });

  it("fails closed with 503 when ADMIN_TOKEN is not configured", async () => {
    env.ADMIN_TOKEN = "";
    const res1 = await request(app).get("/api/v1/api-keys");
    expect(res1.status).toBe(503);
    const res2 = await request(app).get("/api/v1/webhooks");
    expect(res2.status).toBe(503);
    const res3 = await request(app).get("/api/v1/admin/overview");
    expect(res3.status).toBe(503);
  });

  it("rejects wrong admin token with 401 when ADMIN_TOKEN is set", async () => {
    env.ADMIN_TOKEN = "correct-admin-token-xyz";
    const res = await request(app)
      .get("/api/v1/api-keys")
      .set("Authorization", "Bearer wrong-token");
    expect(res.status).toBe(401);
  });

  it("validates recipientPublicKey format on POST /api/v1/requests", async () => {
    const res = await request(app)
      .post("/api/v1/requests")
      .send({ label: "Invoices", recipientPublicKey: "not-an-age-key" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Invalid request parameters");
  });
});
