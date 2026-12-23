export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "File_secure API",
    version: "1.0.0",
    description:
      "Zero-signup Encrypted File Vault & Ephemeral Sharing API. Supports client-side .fsec drops, burn-after-reading links, server-side AES-256-GCM crypto endpoints, and HMAC-signed webhooks.",
  },
  servers: [{ url: "/api/v1" }],
  paths: {
    "/health": {
      get: {
        summary: "Service healthcheck",
        responses: { "200": { description: "Postgres and Redis status" } },
      },
    },
    "/drops": {
      post: {
        summary: "Upload an encrypted file drop",
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                required: ["file"],
                properties: {
                  file: { type: "string", format: "binary" },
                  originalFilename: { type: "string" },
                  ttlMinutes: { type: "integer", default: 1440 },
                  maxDownloads: { type: "integer" },
                  passcode: { type: "string" },
                  isClientEncrypted: { type: "boolean", default: true },
                },
              },
            },
          },
        },
        responses: { "201": { description: "Drop created" } },
      },
    },
    "/drops/{token}": {
      get: {
        summary: "Get drop metadata",
        parameters: [{ name: "token", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Drop metadata" }, "404": { description: "Not found" } },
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
    "/drops/{token}/download": {
      post: {
        summary: "Download drop ciphertext (enforces passcode and burn-after-reading)",
        parameters: [{ name: "token", in: "path", required: true, schema: { type: "string" } }],
        requestBody: {
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: { passcode: { type: "string" } },
              },
            },
          },
        },
        responses: { "200": { description: "Binary ciphertext stream" } },
      },
    },
    "/crypto/encrypt": {
      post: {
        summary: "Server-side AES-256-GCM .fsec encryption (for CLI/CI)",
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                required: ["file", "password"],
                properties: {
                  file: { type: "string", format: "binary" },
                  password: { type: "string" },
                },
              },
            },
          },
        },
        responses: { "200": { description: "Encrypted .fsec binary" } },
      },
    },
    "/crypto/decrypt": {
      post: {
        summary: "Server-side AES-256-GCM .fsec decryption (for CLI/CI)",
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                required: ["file", "password"],
                properties: {
                  file: { type: "string", format: "binary" },
                  password: { type: "string" },
                },
              },
            },
          },
        },
        responses: { "200": { description: "Decrypted file binary" } },
      },
    },
    "/webhooks": {
      get: { summary: "List webhooks", responses: { "200": { description: "Webhook list" } } },
      post: {
        summary: "Register webhook",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["url", "events"],
                properties: {
                  url: { type: "string" },
                  events: { type: "array", items: { type: "string" } },
                },
              },
            },
          },
        },
        responses: { "201": { description: "Webhook created" } },
      },
    },
  },
};
