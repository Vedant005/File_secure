# File_secure — Zero-Signup File Encryption & Ephemeral Sharing

A free, zero-login **File Encryption & Zero-Knowledge Sharing Platform** inspired by browser-first privacy tools, backed by a Node.js + Express + Prisma + BullMQ + Redis microservice.

## Features

### For Normal Users (No Sign-In Required)
- **100% Client-Side File Encryption & Decryption (`.fsec`)**: Encrypts files locally in your browser using Web Crypto API (`AES-256-GCM` + `PBKDF2-SHA256` 600,000 iterations). Files never leave your device.
- **Keyfile + Password (2FA)**: Encrypt with a password, a `.key` file, or both.
- **Passphrase Generator & Strength Meter**: Generate strong cryptographic passphrases with real-time entropy feedback.
- **Image EXIF / Metadata Stripper**: Strip GPS & camera metadata from JPEG/PNG/WebP images before encryption.
- **Secret Text / Notes**: Encrypt sensitive text snippets into copyable `FSEC1:...` armored strings.
- **Local SHA-256 Verifier**: Compute and verify file checksums locally without uploading.
- **Zero-Knowledge Ephemeral Share Drops**: Encrypt in-browser, upload only ciphertext, and share a `/s/:token#key` link with auto-expiry, burn-after-reading, and optional passcode.

### For Developers
- **Versioned REST API (`/api/v1`)** with interactive **Swagger UI** at `/docs`.
- **Stateless CLI/CI Crypto Endpoints**: `POST /api/v1/crypto/encrypt` & `/decrypt`.
- **Ephemeral Drop API**: `POST /api/v1/drops`, `GET /api/v1/drops/:token`, `POST /api/v1/drops/:token/download`, `DELETE /api/v1/drops/:token`.
- **Pluggable Storage**: Local disk (`./storage`) or S3/MinIO/R2 (`STORAGE_DRIVER=s3`).
- **BullMQ Background Worker**: Verifies ciphertext hashes and automatically purges expired drops.
- **HMAC-SHA256 Webhooks**: Subscribe to `drop.created`, `drop.verified`, `drop.downloaded`, and `drop.expired`.

## Quick Start

### Option 1: Docker Compose (Recommended)
```bash
docker compose up --build
```
Open `http://localhost:3000` (Web UI) or `http://localhost:3000/docs` (Swagger API).

### Option 2: Local Development
```bash
npm install
cp .env.example .env
npx prisma generate
npx prisma migrate dev
npm run dev      # API + Web UI
npm run worker   # BullMQ verification & auto-expiry worker
```

## Verification
```bash
npx tsc --noEmit
npm run build
npm test
```
