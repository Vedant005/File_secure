export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "File_secure API",
    version: "2.0.0",
    description:
      "Zero-signup, zero-knowledge file encryption & ephemeral sharing API. Supports standard age (.age) with hybrid Post-Quantum ML-KEM-768+X25519 keys, HKDF chunked AES-256-GCM drops, optional S3/R2 presigned direct uploads, atomic burn-after-reading, and HMAC-signed webhooks.",
  },
  servers: [{ url: "/api/v1" }],
  paths: {
    "/health": {
      get: {
        summary: "Service healthcheck",
        responses: {
          "200": { description: "Postgres and Redis healthy" },
          "503": { description: "Degraded dependency" },
        },
      },
    },
    "/drops": {
      post: {
        summary: "Upload a zero-knowledge encrypted drop (streaming disk temp storage)",
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                required: ["file"],
                properties: {
                  file: { type: "string", format: "binary" },
                  encryptedMeta: { type: "string", description: "Base64 AES-GCM encrypted JSON metadata" },
                  encryptionMode: { type: "string", enum: ["url-fragment", "password", "age"] },
                  isBundle: { type: "boolean", default: false },
                  kdfSalt: { type: "string" },
                  kdfMemoryKiB: { type: "integer" },
                  kdfIterations: { type: "integer" },
                  chunkNoncePrefix: { type: "string" },
                  chunkSize: { type: "integer" },
                  authKeyHash: { type: "string" },
                  ttlMinutes: { type: "integer", default: 1440 },
                  maxDownloads: { type: "integer" },
                  passcode: { type: "string" },
                },
              },
            },
          },
        },
        responses: { "201": { description: "Drop created" } },
      },
    },
    "/drops/presign": {
      post: {
        summary: "Request a presigned S3/R2 upload URL (requires STORAGE_DRIVER=s3)",
        responses: { "201": { description: "Presigned URL issued" }, "501": { description: "Not enabled on local driver" } },
      },
    },
    "/drops/{token}/complete": {
      post: {
        summary: "Finalize a presigned S3/R2 upload and queue verification/expiry jobs",
        parameters: [
          { name: "token", in: "path", required: true, schema: { type: "string" } },
          { name: "X-Delete-Token", in: "header", required: true, schema: { type: "string" } },
        ],
        responses: { "200": { description: "Drop activated" } },
      },
    },
    "/drops/{token}": {
      get: {
        summary: "Get drop metadata (opaque ciphertext metadata in zero-knowledge mode)",
        parameters: [{ name: "token", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Drop metadata" }, "404": { description: "Not found" }, "410": { description: "Expired/burned/deleted" } },
      },
      delete: {
        summary: "Delete drop using delete token",
        parameters: [
          { name: "token", in: "path", required: true, schema: { type: "string" } },
          { name: "X-Delete-Token", in: "header", required: true, schema: { type: "string" } },
        ],
        responses: { "200": { description: "Drop deleted" } },
      },
    },
    "/drops/{token}/jobs": {
      get: {
        summary: "Inspect background verification and expiration jobs for a drop",
        parameters: [{ name: "token", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Job list" } },
      },
    },
    "/drops/{token}/download": {
      post: {
        summary: "Stream drop ciphertext (enforces passcode, optional authKey, and atomic burn-after-reading)",
        parameters: [{ name: "token", in: "path", required: true, schema: { type: "string" } }],
        requestBody: {
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  passcode: { type: "string" },
                  authKey: { type: "string" },
                },
              },
            },
          },
        },
        responses: { "200": { description: "Binary ciphertext stream" }, "410": { description: "Expired or burned" } },
      },
    },
    "/crypto/keypair": {
      post: {
        summary: "Generate a hybrid Post-Quantum age keypair (ML-KEM-768 + X25519)",
        responses: { "201": { description: "Identity & recipient keys" } },
      },
    },
    "/crypto/encrypt": {
      post: {
        summary: "Server-side standard .age encryption (passphrase or recipient public key)",
        responses: { "200": { description: "Encrypted .age binary or ASCII armor" } },
      },
    },
    "/crypto/decrypt": {
      post: {
        summary: "Server-side standard .age decryption (passphrase or identity private key)",
        responses: { "200": { description: "Decrypted file binary" } },
      },
    },
    "/webhooks": {
      get: { summary: "List webhooks", responses: { "200": { description: "Webhook list" } } },
      post: {
        summary: "Register webhook",
        responses: { "201": { description: "Webhook created" } },
      },
    },
    "/webhooks/{id}": {
      delete: {
        summary: "Delete webhook",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Webhook deleted" }, "404": { description: "Not found" } },
      },
    },
  },
};
