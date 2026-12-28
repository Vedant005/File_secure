import { useState } from "react";
import { Check, Copy, QrCode, Share2, Trash2 } from "lucide-react";
import { Dropzone } from "../components/Dropzone";
import { PasswordInput } from "../components/PasswordInput";
import { ProgressBar } from "../components/ProgressBar";
import { QRCodeModal } from "../components/QRCodeModal";
import { deleteDrop, uploadEncryptedDrop } from "../lib/api";
import { type FileWithPath, packFilesToZip } from "../lib/crypto/bundle";
import {
  DEFAULT_ARGON2_ITERATIONS,
  DEFAULT_ARGON2_MEMORY_KIB,
  DEFAULT_CHUNK_SIZE,
  deriveArgon2Key,
  deriveDropSubkeys,
  encryptDropMetadata,
  generateMasterKey,
  generateNoncePrefix,
  generateSalt,
  packEncryptedDrop,
} from "../lib/crypto/dropCrypto";
import { bytesToBase64, bytesToBase64Url, formatBytes } from "../lib/format";
import { saveDrop } from "../lib/storage/myDrops";

type ShareMode = "url-fragment" | "password";

export default function SharePage() {
  const [items, setItems] = useState<FileWithPath[]>([]);
  const [shareMode, setShareMode] = useState<ShareMode>("url-fragment");
  const [sharePassword, setSharePassword] = useState("");
  const [note, setNote] = useState("");
  const [ttlMinutes, setTtlMinutes] = useState("1440");
  const [maxDownloads, setMaxDownloads] = useState("1");
  const [passcode, setPasscode] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ label: string; percent: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{
    token: string;
    deleteToken: string;
    shareUrl: string;
    expiresAt: string;
    sizeBytes: number;
    mode: ShareMode;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  const handleCreateDrop = async () => {
    if (items.length === 0) return;
    if (shareMode === "password" && !sharePassword) {
      setError("Enter a password for Password-Mode sharing.");
      return;
    }

    setBusy(true);
    setError(null);
    setCreated(null);

    try {
      const isBundle = items.length > 1;
      let plainBytes: Uint8Array;
      let metaName: string;
      let metaMime: string;
      let bundleFiles: Array<{ name: string; size: number }> | undefined;

      if (isBundle) {
        setProgress({ label: "Packing files into encrypted bundle...", percent: 10 });
        const packed = await packFilesToZip(items, (p) =>
          setProgress({ label: "Packing files into ZIP...", percent: Math.round(p * 0.3) })
        );
        plainBytes = packed.bytes;
        metaName = `secure-bundle-${items.length}-files.zip`;
        metaMime = "application/zip";
        bundleFiles = packed.files;
      } else {
        const f = items[0].file;
        setProgress({ label: "Reading file locally...", percent: 15 });
        plainBytes = new Uint8Array(await f.arrayBuffer());
        metaName = f.name;
        metaMime = f.type || "application/octet-stream";
      }

      const noncePrefix = generateNoncePrefix();
      let masterKey: Uint8Array;
      let kdfSaltB64: string | undefined;

      if (shareMode === "password") {
        setProgress({ label: "Deriving key with Argon2id...", percent: 35 });
        const salt = generateSalt();
        kdfSaltB64 = bytesToBase64(salt);
        masterKey = await deriveArgon2Key(sharePassword, salt, {
          memoryKiB: DEFAULT_ARGON2_MEMORY_KIB,
          iterations: DEFAULT_ARGON2_ITERATIONS,
        });
      } else {
        masterKey = generateMasterKey();
      }

      setProgress({ label: "Splitting subkeys with HKDF-SHA256...", percent: 45 });
      const { contentKey, metaKey, authKeyHash } = await deriveDropSubkeys(masterKey);

      setProgress({ label: "Encrypting metadata envelope...", percent: 50 });
      const encryptedMeta = await encryptDropMetadata(metaKey, {
        name: metaName,
        mime: metaMime,
        size: plainBytes.byteLength,
        isBundle,
        files: bundleFiles,
        note: note.trim() || undefined,
      });

      const encryptedBlob = await packEncryptedDrop(
        contentKey,
        noncePrefix,
        plainBytes,
        DEFAULT_CHUNK_SIZE,
        (pct) =>
          setProgress({
            label: "Encrypting 1 MB chunks in browser...",
            percent: 50 + Math.round(pct * 0.3),
          })
      );

      setProgress({ label: "Uploading ciphertext only...", percent: 88 });
      const form = new FormData();
      const blobPart = new Uint8Array(encryptedBlob.byteLength);
      blobPart.set(encryptedBlob);
      form.append(
        "file",
        new Blob([blobPart], { type: "application/octet-stream" }),
        "encrypted.bin"
      );
      form.append("encryptedMeta", encryptedMeta);
      form.append("encryptionMode", shareMode);
      form.append("isBundle", isBundle ? "true" : "false");
      form.append("chunkNoncePrefix", bytesToBase64(noncePrefix));
      form.append("chunkSize", String(DEFAULT_CHUNK_SIZE));
      form.append("authKeyHash", authKeyHash);
      if (kdfSaltB64) {
        form.append("kdfSalt", kdfSaltB64);
        form.append("kdfMemoryKiB", String(DEFAULT_ARGON2_MEMORY_KIB));
        form.append("kdfIterations", String(DEFAULT_ARGON2_ITERATIONS));
      }
      form.append("ttlMinutes", ttlMinutes);
      if (maxDownloads) form.append("maxDownloads", maxDownloads);
      if (passcode) form.append("passcode", passcode);
      form.append("isClientEncrypted", "true");

      const data = await uploadEncryptedDrop(form);
      const shareUrl =
        shareMode === "url-fragment"
          ? `${window.location.origin}${data.sharePath}#${bytesToBase64Url(masterKey)}`
          : `${window.location.origin}${data.sharePath}`;

      saveDrop({
        token: data.token,
        deleteToken: data.deleteToken,
        shareUrl,
        label: metaName,
        encryptionMode: shareMode,
        isBundle,
        sizeBytes: data.sizeBytes,
        expiresAt: data.expiresAt,
        maxDownloads: data.maxDownloads,
        createdAt: new Date().toISOString(),
      });

      setProgress({ label: "Ready!", percent: 100 });
      setCreated({
        token: data.token,
        deleteToken: data.deleteToken,
        shareUrl,
        expiresAt: data.expiresAt,
        sizeBytes: data.sizeBytes,
        mode: shareMode,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create share drop");
    } finally {
      setBusy(false);
      setTimeout(() => setProgress(null), 1000);
    }
  };

  const handleCopy = async () => {
    if (!created) return;
    await navigator.clipboard?.writeText(created.shareUrl).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDelete = async () => {
    if (!created) return;
    try {
      await deleteDrop(created.token, created.deleteToken);
      setCreated(null);
      setItems([]);
      setNote("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    }
  };

  return (
    <section className="card space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-fg">Zero-Knowledge Ephemeral Share Drop</h2>
        <p className="text-xs text-muted">
          Filenames, file types, notes, and contents are encrypted in your browser before upload. The server only stores scrambled chunks.
        </p>
      </div>

      <Dropzone
        title="Drop files or a folder to encrypt & share"
        subtitle="Multiple files are automatically zipped client-side before encryption."
        items={items}
        onChange={setItems}
      />

      <div className="space-y-2">
        <label className="block text-xs font-medium text-muted">Key Delivery Mode</label>
        <div className="grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setShareMode("url-fragment")}
            className={`rounded-xl border p-3.5 text-left transition ${
              shareMode === "url-fragment"
                ? "border-accent bg-accent/10"
                : "border-border bg-bg hover:border-accent/50"
            }`}
          >
            <p className="text-sm font-semibold text-fg">Link with #key (Default)</p>
            <p className="mt-1 text-xs text-muted">
              Fast one-click sharing. The key after <span className="font-mono text-fg">#</span> never hits the server.
            </p>
          </button>
          <button
            type="button"
            onClick={() => setShareMode("password")}
            className={`rounded-xl border p-3.5 text-left transition ${
              shareMode === "password"
                ? "border-accent bg-accent/10"
                : "border-border bg-bg hover:border-accent/50"
            }`}
          >
            <p className="text-sm font-semibold text-fg">Password Mode (Argon2id)</p>
            <p className="mt-1 text-xs text-muted">
              Link has no key inside it — share the password separately (e.g. Signal/SMS).
            </p>
          </button>
        </div>
      </div>

      {shareMode === "password" ? (
        <PasswordInput
          id="share-password"
          label="Encryption Password (send separately to recipient)"
          value={sharePassword}
          onChange={setSharePassword}
        />
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="share-ttl" className="mb-1.5 block text-xs font-medium text-muted">
            Auto-Expire After
          </label>
          <select
            id="share-ttl"
            value={ttlMinutes}
            onChange={(e) => setTtlMinutes(e.target.value)}
            className="input"
          >
            <option value="15">15 Minutes</option>
            <option value="60">1 Hour</option>
            <option value="1440">24 Hours</option>
            <option value="10080">7 Days</option>
          </select>
        </div>
        <div>
          <label htmlFor="share-max" className="mb-1.5 block text-xs font-medium text-muted">
            Max Downloads
          </label>
          <select
            id="share-max"
            value={maxDownloads}
            onChange={(e) => setMaxDownloads(e.target.value)}
            className="input"
          >
            <option value="1">1 (Burn After Reading)</option>
            <option value="5">5 Downloads</option>
            <option value="25">25 Downloads</option>
            <option value="">Unlimited until expiry</option>
          </select>
        </div>
        <div>
          <label htmlFor="share-passcode" className="mb-1.5 block text-xs font-medium text-muted">
            Optional Server Passcode
          </label>
          <input
            id="share-passcode"
            type="password"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            placeholder="Extra download gate"
            className="input"
          />
        </div>
      </div>

      <div>
        <label htmlFor="share-note" className="mb-1.5 block text-xs font-medium text-muted">
          Optional Encrypted Sender Note (hidden from server)
        </label>
        <textarea
          id="share-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Message only the recipient will see after unlocking..."
          className="input min-h-[76px]"
        />
      </div>

      {progress ? <ProgressBar label={progress.label} percent={progress.percent} /> : null}

      <button
        type="button"
        className="btn-primary"
        disabled={busy || items.length === 0}
        onClick={handleCreateDrop}
      >
        <Share2 className="h-4 w-4" />
        {busy ? "Encrypting & Uploading..." : "Encrypt & Create Share Link"}
      </button>

      {error ? (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-400">
          {error}
        </div>
      ) : null}

      {created ? (
        <div className="space-y-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-emerald-500">
              Zero-Knowledge Share Link Ready
            </p>
            <span className="font-mono text-xs text-muted">
              {formatBytes(created.sizeBytes)} · Expires{" "}
              {new Date(created.expiresAt).toLocaleString()}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              readOnly
              value={created.shareUrl}
              className="input flex-1 font-mono text-xs"
            />
            <button type="button" className="btn-secondary text-xs" onClick={handleCopy}>
              {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
              {copied ? "Copied" : "Copy"}
            </button>
            <button type="button" className="btn-secondary text-xs" onClick={() => setQrOpen(true)}>
              <QrCode className="h-4 w-4" />
              QR
            </button>
            <button type="button" className="btn-danger text-xs" onClick={handleDelete}>
              <Trash2 className="h-4 w-4" />
              Delete
            </button>
          </div>
          {created.mode === "password" ? (
            <p className="text-xs text-amber-500">
              Remember to send your decryption password through a separate channel!
            </p>
          ) : null}
          <p className="text-[11px] text-muted">
            Saved locally to <span className="font-semibold text-fg">My Drops</span> so you can check status or revoke anytime.
          </p>
        </div>
      ) : null}

      <QRCodeModal
        open={qrOpen}
        url={created?.shareUrl ?? ""}
        onClose={() => setQrOpen(false)}
      />
    </section>
  );
}
