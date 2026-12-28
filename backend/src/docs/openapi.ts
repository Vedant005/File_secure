export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "File_secure API",
    version: "2.1.0",
    description:
      "Zero-signup, zero-knowledge file encryption & ephemeral sharing API. Supports standard age (.age) with hybrid Post-Quantum ML-KEM-768+X25519 keys, HKDF chunked AES-256-GCM drops, Reverse Share encrypted dropboxes, scoped API keys, SSRF-safe HMAC webhooks with retries, and Developer Console overview.",
  },
  servers: [{ url: "/api/v1" }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        description: "ADMIN_TOKEN or scoped ApiKey (fsec_...)",
      },
    },
  },
  paths: {
    "/health": {
      get: {
        summary: "Service healthcheck",
        responses: { "200": { description: "Postgres and Redis healthy" }, "503": { description: "Degraded" } },
      },
    },
    "/drops": {
      post: { summary: "Upload a zero-knowledge encrypted drop", responses: { "201": { description: "Drop created" } } },
    },
    "/drops/presign": {
      post: { summary: "Request a presigned S3/R2 upload URL", responses: { "201": { description: "Presigned URL issued" }, "501": { description: "Local driver" } } },
    },
    "/drops/{token}/complete": {
      post: { summary: "Finalize a presigned S3/R2 upload", responses: { "200": { description: "Drop activated" } } },
    },
    "/drops/{token}": {
      get: { summary: "Get drop metadata", responses: { "200": { description: "Drop metadata" }, "410": { description: "Expired/burned/deleted" } } },
      delete: { summary: "Delete drop using X-Delete-Token", responses: { "200": { description: "Deleted" } } },
    },
    "/drops/{token}/jobs": {
      get: { summary: "Inspect background jobs for a drop", responses: { "200": { description: "Job list" } } },
    },
    "/drops/{token}/download": {
      post: { summary: "Stream drop ciphertext (enforces passcode, authKey, burn-after-reading)", responses: { "200": { description: "Ciphertext stream" } } },
    },
    "/requests": {
      post: { summary: "Create a Reverse Share encrypted dropbox link", responses: { "201": { description: "Request created" } } },
    },
    "/requests/{token}": {
      get: { summary: "Public metadata for a file request dropbox", responses: { "200": { description: "Request metadata" } } },
      delete: { summary: "Close a file request (X-Request-Admin-Token)", responses: { "200": { description: "Closed" } } },
    },
    "/requests/{token}/upload": {
      post: { summary: "Anonymously submit an encrypted file to a dropbox", responses: { "201": { description: "Submitted" } } },
    },
    "/requests/{token}/submissions": {
      get: { summary: "List submissions (X-Request-Admin-Token)", responses: { "200": { description: "Submissions list" } } },
    },
    "/crypto/keypair": {
      post: { summary: "Generate a hybrid Post-Quantum age keypair (ML-KEM-768 + X25519)", responses: { "201": { description: "Keypair" } } },
    },
    "/crypto/encrypt": {
      post: { summary: "Server-side standard .age encryption", responses: { "200": { description: "Encrypted .age" } } },
    },
    "/crypto/decrypt": {
      post: { summary: "Server-side standard .age decryption", responses: { "200": { description: "Decrypted file" } } },
    },
    "/api-keys": {
      get: { summary: "List API keys", security: [{ bearerAuth: [] }], responses: { "200": { description: "API key list" } } },
      post: { summary: "Create scoped API key", security: [{ bearerAuth: [] }], responses: { "201": { description: "Created key (plaintext shown once)" } } },
    },
    "/api-keys/{id}": {
      delete: { summary: "Revoke API key", security: [{ bearerAuth: [] }], responses: { "200": { description: "Revoked" } } },
    },
    "/webhooks": {
      get: { summary: "List webhooks", security: [{ bearerAuth: [] }], responses: { "200": { description: "Webhook list" } } },
      post: { summary: "Register SSRF-checked HMAC webhook", security: [{ bearerAuth: [] }], responses: { "201": { description: "Webhook created" } } },
    },
    "/webhooks/{id}": {
      delete: { summary: "Delete webhook", security: [{ bearerAuth: [] }], responses: { "200": { description: "Deleted" } } },
    },
    "/webhooks/{id}/deliveries": {
      get: { summary: "List recent webhook deliveries", security: [{ bearerAuth: [] }], responses: { "200": { description: "Delivery logs" } } },
    },
    "/webhooks/{id}/test": {
      post: { summary: "Send a test webhook event", security: [{ bearerAuth: [] }], responses: { "200": { description: "Delivered" }, "502": { description: "Failed" } } },
    },
    "/admin/overview": {
      get: { summary: "Developer console job & drop overview", security: [{ bearerAuth: [] }], responses: { "200": { description: "Counts and recent jobs" } } },
    },
    "/p2p/config": {
      get: {
        summary: "Get WebRTC STUN/TURN ICE server configuration (WebSocket signaling at /ws)",
        responses: { "200": { description: "ICE server config and signalingPath" } },
      },
    },
  },
};
