# File_secure — Zero-Signup Encryption, Ephemeral Sharing & Privacy Toolkit

**File_secure** is a free, zero-login privacy platform for encrypting files locally, sharing zero-knowledge expiring links, sending files directly browser-to-browser, signing/verifying files with post-quantum cryptography, and stripping hidden metadata — all with a modern **React + Vite + Tailwind** frontend and a hardened **Node.js + Express + Prisma + BullMQ + Redis** backend.

> **Core promise:** For every client-side feature and Share Drop, your **files, filenames, notes, and encryption keys never leave your browser in readable form**.

---

## Table of Contents

- [Project Structure](#project-structure)
- [Features in Detail](#features-in-detail)
- [Simple User Flows for Every Feature](#simple-user-flows-for-every-feature)
- [How Zero-Knowledge Encryption Works (Plain English)](#how-zero-knowledge-encryption-works-plain-english)
- [Quick Start](#quick-start)
- [Environment Variables](#environment-variables)
- [API Overview](#api-overview)
- [Security & Hardening Highlights](#security--hardening-highlights)
- [Verification & Tests](#verification--tests)

---

## Project Structure

```text
File_secure/
├── package.json              # Root scripts to run/build/test both apps
├── Dockerfile                # Multi-stage build (frontend + backend)
├── docker-compose.yml        # PostgreSQL 16 + Redis 7 + API + Worker
├── .env.example              # Environment configuration template
├── frontend/                 # React + Vite + TypeScript + Tailwind SPA (Offline PWA)
│   ├── public/icon.svg
│   ├── vite.config.ts        # Vite dev proxy (/api, /docs, /ws) + PWA config
│   └── src/
│       ├── components/       # Layout, Dropzone, PasswordInput, ProgressBar, QRCodeModal
│       ├── lib/
│       │   ├── api.ts        # Typed API client for /api/v1
│       │   ├── crypto/       # age, HKDF chunked AES-GCM, ZIP bundle, Shamir, PQ signing, metadata scrubber, EXIF strip
│       │   ├── storage/      # Local-only browser history (My Drops & My Requests)
│       │   └── webrtc/       # WebRTC DataChannel P2P client
│       └── pages/            # Lazy-loaded pages for every feature
└── backend/                  # Express 5 API + Prisma + BullMQ Worker + WS Signaling
    ├── prisma/schema.prisma  # Drop, Job, DropRequest, ApiKey, Webhook, WebhookDelivery
    ├── tests/                # Vitest unit, API, security, and WebSocket tests
    └── src/
        ├── config/env.ts     # Zod-validated env loader
        ├── docs/openapi.ts   # Swagger / OpenAPI 3.0 spec
        ├── jobs/             # BullMQ queue & streaming background worker
        ├── middleware/       # ADMIN_TOKEN guard, scoped ApiKey auth, centralized errorHandler
        ├── routes/v1/        # drops, crypto, requests, apiKeys, webhooks, admin, p2p, health
        └── services/         # age + HKDF crypto, local/S3 storage, SSRF check, secretBox, webhooks, WS signaling
```

---

## Features

### 1. Local File & Folder Encryption (`/`)

- **Standard `.age` format (no custom lock-in):** Uses `age-encryption` — encrypted `.age` files can even be decrypted offline with the official `age` CLI.
- **Three ways to lock files:**
  1. **Password** (with Diceware word-phrase generator, random password generator, and entropy strength meter).
  2. **Keyfile / 2FA** (download a random 256-bit `.key` file and combine it with a password).
  3. **Hybrid Post-Quantum Public Key (`age1pq1...`)** — combines classical `X25519` with NIST-standardized `ML-KEM-768` so files stay safe even against future "harvest now, decrypt later" quantum attacks.
- **Multi-file & folder support:** Drop multiple files or an entire folder and optionally bundle them into one encrypted `.zip.age` file.
- **Built-in image EXIF strip toggle:** Removes GPS & camera info from JPEG/PNG/WebP images before encrypting.
- **Zero network uploads:** Everything happens strictly inside your browser.

### 2. Zero-Knowledge Ephemeral Share Drops (`/share` & `/s/:token#key`)

- **Hidden metadata:** Real filenames, MIME types, bundle file lists, and optional sender notes are encrypted in the browser (`encrypted_meta`) — the server only stores opaque encrypted blobs.
- **Chunked authenticated encryption:** Files are split into **1 MiB chunks** and locked with `AES-256-GCM` using **HKDF-SHA256** subkeys (`contentKey`, `metaKey`, `authKey`). Tampering, reordering, or dropping any chunk fails decryption immediately.
- **Two sharing modes:**
  - **Link with `#key` (default):** Decryption key stays after `#` in the URL — browsers never send `#fragment` values to the server.
  - **Password Mode (`Argon2id`):** No key in the URL; send the link via email and the password separately over SMS/Signal.
- **Ephemeral controls:** Auto-expiry (`15m`, `1h`, `24h`, `7d`), **burn-after-reading** (`1`, `5`, `25`, or unlimited downloads) enforced atomically to prevent race conditions, and optional **server passcode**.
- **Recipient page (`/s/:token#key`):** Strictly XSS-safe React rendering (never `innerHTML`), SHA-256 ciphertext verification badge, **safe in-browser preview** (images, plain text/JSON/Markdown, sandboxed PDF — never raw HTML/SVG), and **selective single-file extraction** from ZIP bundles.
- **QR codes & instant revoke:** Show/download QR SVG for any share link and delete drops immediately using the `deleteToken`.

### 3. Request a File — Reverse Share Dropboxes (`/request` & `/r/:token`)

- Create a public upload link where clients, teammates, or anyone can send you **encrypted files without signing up**.
- Optionally generates a **hybrid Post-Quantum `age1pq1...` keypair** automatically — senders lock files directly to your public key, and **only your saved private key** can unlock them.
- Set title, max submissions, and expiry time. Download & decrypt received submissions right from `/request`, or close the link anytime.

### 4. Direct Peer-to-Peer Transfer (`/p2p`)

- Stream files **straight from your browser to another person's browser** using WebRTC DataChannels — **zero server storage and zero cloud size limit**.
- Uses a built-in ephemeral WebSocket signaling server (`/ws`) with **6-character pairing codes** and QR links (`/p2p#CODE`).
- Automatically encrypted in transit with **DTLS**, shows a **6-digit safety code** so both peers can confirm no man-in-the-middle, verifies each file with **SHA-256**, and offers a one-click fallback to `/share` if a firewall blocks P2P.

### 5. Deep Metadata Inspector & Scrubber (`/tools`)

- Inspect and strip hidden identifying metadata **100% offline in your browser** for:
  - **Images (`JPEG`, `PNG`, `WebP`):** Detects EXIF/GPS/XMP/IPTC/comment/text chunks and strips them via Canvas re-encode.
  - **PDFs (`.pdf`):** Uses lazy-loaded `pdf-lib` to inspect and clear `Title`, `Author`, `Subject`, `Keywords`, `Creator`, `Producer`, dates, and XMP metadata streams.
  - **Office documents (`.docx`, `.xlsx`, `.pptx`):** Uses lazy-loaded `jszip` to inspect and blank `docProps/core.xml` and `docProps/app.xml` while leaving your actual document body untouched.
- Displays a clear **before vs. after** field count before downloading the cleaned copy.

### 6. Secret Text & Notes (`/notes`)

- Encrypt text snippets, credentials, or API keys locally into copyable **ASCII-armored `.age` text** (`-----BEGIN AGE ENCRYPTED FILE-----`).
- One-click **Share as Burn-After-Reading Link** creates a 1-download encrypted drop with QR code.

### 7. Local SHA-256 Integrity Verifier (`/verify`)

- Compute a file's SHA-256 checksum completely offline and paste an expected digest to get instant **MATCH / MISMATCH** feedback.

### 8. Detached File Signing & Shamir's Secret Sharing (`/advanced`)

- **Detached File Signing (`.sig.json`):** Prove who created a file and that it wasn't altered, using classical **`Ed25519`** or **hybrid Post-Quantum `Ed25519 + ML-DSA-65` (FIPS 204)**. Pin a sender's public key during verification.
- **Shamir's Secret Sharing (`K-of-N`):** Mathematically split any password or recovery key into `N` printable `FSS1:...` shares (with CRC-16 typo detection) so **any `K` shares** reconstruct the secret, while fewer than `K` reveal nothing.

### 9. Local-Only Drop History (`/my-drops`)

- Tracks every Share Drop created in your browser using `localStorage` (no account needed).
- Check live server & background worker job statuses (`verify_drop`, `expire_drop`), copy links, show QR codes, and revoke drops anytime.

### 10. Developer Console & Hardened REST API (`/developer` & `/docs`)

- Unlocked with your server's `ADMIN_TOKEN` (stored strictly in `sessionStorage`; fails closed with `503` if unset).
- **Scoped API Keys (`ApiKey`):** Create keys with granular scopes (`drops:write`, `drops:read`, `drops:delete`, `crypto:use`, `webhooks:manage`, `requests:manage`), copy plaintext once, and soft-revoke anytime.
- **HMAC-SHA256 Webhooks (`Webhook` + `WebhookDelivery`):** SSRF-protected URLs (blocks localhost, private/loopback/metadata IPs, and DNS rebinding), signing secrets encrypted at rest with `ENCRYPTION_MASTER_KEY`, **exponential-backoff retries** via BullMQ, test ping button, and delivery log viewer.
- **Job Monitoring:** Live counts for active keys, webhooks, drops, and recent background jobs.
- **Interactive Swagger UI:** Available at `/docs`.
- **Large-file scaling:** Streaming disk temp uploads (`putFromPath` / `getObjectStream`), plus optional **S3 / Cloudflare R2 presigned direct uploads** (`/api/v1/drops/presign` & `/complete`) so huge files bypass the Express server completely.

### 11. Offline-Ready PWA & Theme Toggle

- Installable desktop/mobile Progressive Web App (`vite-plugin-pwa`). After first load, all local features (`.age` encryption, notes, SHA-256 verification, signing, Shamir splitting, and metadata scrubbing) work **completely offline**.
- Includes a **dark/light theme toggle** with zero-flash theme initialization.

---

## User Flows for Every Feature

### Flow 1: Encrypt or Decrypt a File Locally (`/`)

1. Open **Encrypt** (`/`).
2. Drop one or more files (or an entire folder).
3. Choose **Password / Keyfile (2FA)** or **Post-Quantum Public Key (`age1pq1...`)**.
4. _(Optional)_ Keep **Strip image EXIF** checked, or check **Bundle into one ZIP**.
5. Click **Encrypt Locally** → your browser locks everything and saves the `.age` file straight to your Downloads folder (**0 bytes uploaded**).
6. To unlock later, switch to **Decrypt**, drop the `.age` file, enter the same password/keyfile/private key, and click **Decrypt Locally**.

### Flow 2: Share a Secret File Link (`/share` → `/s/:token#key`)

```mermaid
sequenceDiagram
    participant You as Sender (Browser)
    participant API as File_secure Server
    participant Friend as Recipient (Browser)

    You->>You: Pick files, lock in 1 MB chunks + hide filename
    You->>API: Upload ONLY scrambled chunks
    API-->>You: Return drop ID + delete token
    You-->>Friend: Share /s/<id>#<secret-key> (key after # stays local!)
    Friend->>API: Open /s/<id> and download scrambled chunks
    Friend->>Friend: Read #<secret-key>, unlock filename, preview & save
```

1. Open **Share Drop** (`/share`) and drop files/folders.
2. Pick **Link with `#key`** (one-click link) or **Password Mode** (send password separately).
3. Choose expiry time, download limit (default: **1 — Burn After Reading**), optional server passcode, and optional secret note.
4. Click **Encrypt & Create Share Link** → copy the link or show the **QR code**.
5. Your friend opens the link → sees the unlocked filename/note → previews safely (image/text/PDF) or downloads individual/all files. Once the download limit is hit, the server deletes the file permanently.

### Flow 3: Request a File from Someone (`/request` → `/r/:token`)

1. Open **Request File** (`/request`), type a title (e.g. `Tax Documents 2026`), and keep **Generate hybrid Post-Quantum keypair** checked.
2. Click **Create Encrypted Dropbox Link** → copy or share the `/r/:token` link (and download a backup of your private key).
3. The sender opens `/r/:token` (no login needed!), drops their files, and clicks **Encrypt & Submit Securely**. Their browser locks the files to _your_ public key before uploading.
4. Back on `/request`, click **Submissions** → **Download & Decrypt** to unlock the files locally with your saved private key.

### Flow 4: Direct Browser-to-Browser Transfer (`/p2p`)

1. **Sender** opens **P2P** (`/p2p`), chooses **Send**, and clicks **Create 6-Character Pairing Code** (e.g. `K7M9PQ`).
2. **Receiver** opens **P2P** on another device/tab, chooses **Receive**, enters `K7M9PQ` (or scans the QR code), and clicks **Connect to Peer**.
3. Both screens display the same **6-digit DTLS safety code** to verify the connection isn't intercepted.
4. Sender drops files and clicks **Send Directly** → files stream straight device-to-device with SHA-256 verification and **zero cloud storage**.
5. If a strict firewall blocks direct P2P, click **Switch to an encrypted Share Drop**.

### Flow 5: Clean Hidden Metadata (`/tools`)

1. Open **Metadata** (`/tools`).
2. Drop an image, PDF, or Office doc (`.docx`, `.xlsx`, `.pptx`).
3. Review the list of hidden fields found (GPS, Author, Company, Producer, timestamps, XMP).
4. Click **Scrub Metadata** → see the **Before → After** count drop to zero identifying fields → click **Download Clean File**.

### Flow 6: Secret Notes (`/notes`)

1. Open **Secret Notes** (`/notes`), type a secret message or API key.
2. Either enter a password and click **Encrypt Locally** to get copyable `-----BEGIN AGE ENCRYPTED FILE-----` text, **or** click **Share as Burn-After-Reading Link** to send it as a one-time link.

### Flow 7: Verify a File Checksum (`/verify`)

1. Open **Verify Hash** (`/verify`).
2. Drop any file → get its SHA-256 hash immediately (computed locally).
3. Paste the expected hash → see green **Exact MATCH** or red **MISMATCH**.

### Flow 8: Sign a File or Split a Secret Key (`/advanced`)

- **File Signing:**
  1. Click **Generate Keypair** (`Ed25519 + ML-DSA-65` hybrid PQ recommended) and save your secret key safely.
  2. Drop a file and click **Sign File** → downloads a detached `.sig.json` proof.
  3. Anyone can verify later by dropping the file, pasting the `.sig.json` (and optionally pinning your public key), and clicking **Verify Signature**.
- **Shamir's Secret Sharing (`K-of-N`):**
  1. Type a secret (e.g. a master passphrase), pick total shares `N` (e.g. `5`) and required `K` (e.g. `3`), and click **Generate Shares**.
  2. Give one share to each trusted person/location.
  3. Later, paste **any 3** of those 5 shares into **Recover Secret** to get the exact original secret back.

### Flow 9: Manage Past Drops (`/my-drops`)

1. Open **My Drops** (`/my-drops`) — automatically populated from this browser's `localStorage`.
2. Click **Status** to inspect background `verify_drop` / `expire_drop` job status, **Copy** / **QR** to re-share, or **Revoke** to permanently delete a drop from the server right now.

### Flow 10: Developer Console (`/developer`)

1. Set `ADMIN_TOKEN` in your server's `.env`.
2. Open **Developer** (`/developer`) and enter `ADMIN_TOKEN` (kept in `sessionStorage` only).
3. Create/revoke **scoped API keys**, register **HMAC webhooks** (with **Test** ping and **Logs** inspection), and monitor live **drop & job queue counts**.

---

## How Zero-Knowledge Encryption Works

When you create a Share Drop, your browser creates **one random Master Secret** and splits it with **HKDF-SHA256** into three separate keys:

1. **File Key** → locks every 1 MB file chunk with `AES-256-GCM` (numbered so chunks can't be swapped or dropped).
2. **Metadata Key** → locks your real filename, file type, bundle file list, and sender note into `encrypted_meta`.
3. **Auth Key** → optional proof sent during download (the server only stores its SHA-256 hash).

Your share link looks like:

```text
https://yourapp.com / s / x9K2mPqR  #  AbCdEf123456_SecretKey
                    └───┘ └────────┘    └────────────────────┘
                    route  drop ID        MASTER KEY (never
                          (sent to         sent to server!)
                           server)
```

- **What the server CAN see:** drop ID, encrypted blob size, expiry date, download count, hashed delete token, and optional hashed passcode.
- **What the server CANNOT see:** file contents, real filename, file type, sender note, or the decryption key.

---

## Quick Start

### Option 1: Docker Compose (Recommended)

```bash
cp .env.example .env
# Optional: set ADMIN_TOKEN in .env to enable /developer
docker compose up --build
```

- Web UI: `http://localhost:3000`
- Swagger API Docs: `http://localhost:3000/docs`
- WebSocket P2P Signaling: `ws://localhost:3000/ws`

### Option 2: Local Development

Requires **Node.js ≥ 22** (or ≥ 20.19), **PostgreSQL**, and **Redis ≥ 5.0** (BullMQ 5.x requires Redis 5+; on Windows use Docker `redis:7-alpine` instead of legacy Redis 3.0).

```bash
# 1. Install backend + frontend dependencies
npm run install:all

# 2. Configure environment
cp .env.example .env

# 3. Generate Prisma client & push/migrate schema
npm run prisma:generate
cd backend && npx prisma db push && cd ..

# 4. Run API, Worker, and Frontend (3 terminals)
npm run backend:dev    # API + WS signaling on http://localhost:3000
npm run worker:dev     # BullMQ verification, expiry & webhook retry worker
npm run frontend:dev   # React + Vite dev server on http://localhost:5173
```

---

## Environment Variables

See [.env.example](./.env.example) for the complete reference:

| Variable                                                                  | Default                  | Purpose                                                                                                           |
| ------------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `PORT`                                                                    | `3000`                   | API & WebSocket server port                                                                                       |
| `DATABASE_URL`                                                            | _(required)_             | PostgreSQL connection string                                                                                      |
| `REDIS_URL`                                                               | `redis://localhost:6379` | Redis 5+ connection string for BullMQ                                                                             |
| `CORS_ORIGIN`                                                             | `""`                     | Comma-separated allowed origins (production allowlist)                                                            |
| `STORAGE_DRIVER`                                                          | `local`                  | `local` disk or `s3` (S3 / Cloudflare R2 / MinIO)                                                                 |
| `STORAGE_LOCAL_DIR`                                                       | `./storage`              | Local directory for encrypted blobs                                                                               |
| `UPLOAD_TEMP_DIR`                                                         | `<storage>/.tmp`         | Temp folder for streaming Multer disk uploads                                                                     |
| `MAX_DROP_SIZE_MB`                                                        | `100`                    | Max upload size (raise when using S3/R2 presigned URLs)                                                           |
| `DEFAULT_TTL_MINUTES`                                                     | `1440`                   | Default drop expiry (24 hours)                                                                                    |
| `S3_BUCKET`, `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | `""`                     | Required when `STORAGE_DRIVER=s3` (enables direct presigned uploads)                                              |
| `ADMIN_TOKEN`                                                             | `""`                     | Protects `/developer`, `/api/v1/api-keys`, `/api/v1/webhooks`, `/api/v1/admin` (fails closed with `503` if empty) |
| `ENCRYPTION_MASTER_KEY`                                                   | `""`                     | Optional 64-hex-char key to encrypt webhook signing secrets at rest                                               |
| `STUN_URLS`, `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`               | Google STUN              | WebRTC ICE servers for `/p2p` transfers                                                                           |

> **Tip for large files on free-tier hosting:** Set `STORAGE_DRIVER=s3` with **Cloudflare R2** (10 GB free storage + zero egress fees) so the browser uploads encrypted blobs directly via presigned URLs (`/api/v1/drops/presign`), bypassing server RAM, disk, and proxy caps.

---

## API Overview

Interactive documentation is served at **`/docs`**.

| Area                           | Endpoints                                                                                                                                                                                                                  |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Health**                     | `GET /api/v1/health`                                                                                                                                                                                                       |
| **Drops**                      | `POST /api/v1/drops`, `POST /api/v1/drops/presign`, `POST /api/v1/drops/:token/complete`, `GET /api/v1/drops/:token`, `GET /api/v1/drops/:token/jobs`, `POST /api/v1/drops/:token/download`, `DELETE /api/v1/drops/:token` |
| **Reverse Share**              | `POST /api/v1/requests`, `GET /api/v1/requests/:token`, `POST /api/v1/requests/:token/upload`, `GET /api/v1/requests/:token/submissions`, `DELETE /api/v1/requests/:token`                                                 |
| **Stateless `.age` Crypto**    | `POST /api/v1/crypto/keypair`, `POST /api/v1/crypto/encrypt`, `POST /api/v1/crypto/decrypt`                                                                                                                                |
| **P2P Signaling**              | `GET /api/v1/p2p/config`, `WS /ws`                                                                                                                                                                                         |
| **API Keys** _(Admin)_         | `POST /api/v1/api-keys`, `GET /api/v1/api-keys`, `DELETE /api/v1/api-keys/:id`                                                                                                                                             |
| **Webhooks** _(Admin / Scope)_ | `POST /api/v1/webhooks`, `GET /api/v1/webhooks`, `DELETE /api/v1/webhooks/:id`, `GET /api/v1/webhooks/:id/deliveries`, `POST /api/v1/webhooks/:id/test`                                                                    |
| **Admin Overview** _(Admin)_   | `GET /api/v1/admin/overview`                                                                                                                                                                                               |

---

## Security & Hardening Highlights

- **Zero legacy format baggage:** Dropped old custom `.fsec` in favor of standard `.age` + HKDF chunked `AES-256-GCM`.
- **XSS-safe rendering:** Recipient share page renders decrypted filenames/notes strictly via React JSX text escaping; never renders untrusted HTML/SVG inline.
- **Atomic burn-after-reading:** Conditional `updateMany` inside `prisma.$transaction` prevents concurrent download races.
- **Timing-safe secrets:** Delete tokens, request admin tokens, download auth keys, and `ADMIN_TOKEN` are compared using `crypto.timingSafeEqual`.
- **SSRF protection:** Webhook URLs reject non-HTTP(S) schemes, localhost, internal hostnames, private/link-local/metadata IP ranges, and DNS entries resolving to blocked IPs.
- **Memory-safe uploads & worker:** Disk temp storage (`multer.diskStorage`) with cleanup in `finally`, streaming local/S3 reads, and streaming SHA-256 hashing in the BullMQ worker.
- **Centralized JSON error handling:** Structured `400`, `401`, `403`, `404`, `409`, `410`, `413`, `501`, `503`, and `500` responses.
- **Fail-closed admin endpoints:** `/api/v1/api-keys`, `/api/v1/webhooks`, and `/api/v1/admin/*` return `503` if `ADMIN_TOKEN` is unset.

---

## Verification & Tests

```bash
# Type-check & build both workspaces
npm run backend:typecheck
npm run frontend:typecheck
npm run build:all

# Run all Vitest suites (backend: 18 tests, frontend: 9 tests)
npm run test:all
```

Test coverage includes standard `.age` + hybrid Post-Quantum keypairs, HKDF subkey splitting & chunk tamper/reorder/truncation rejection, cross-runtime browser↔Node.js compatibility, SSRF blocking, `secretBox` encryption at rest, fail-closed `adminAuth`, WebSocket room pairing & peer limits, `ReceiveDropPage` XSS safety, Shamir `K-of-N` secret sharing, `Ed25519 + ML-DSA-65` hybrid signing, and PDF/DOCX metadata scrubbing.
