import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Download, Eye, FileArchive, Lock, ShieldCheck } from "lucide-react";
import { ProgressBar } from "../components/ProgressBar";
import {
  downloadDropCiphertext,
  fetchDropMeta,
  type PublicDropMeta,
} from "../lib/api";
import { extractFileFromZip } from "../lib/crypto/bundle";
import {
  decryptDropMetadata,
  deriveArgon2Key,
  deriveDropSubkeys,
  type DropMetadata,
  sha256Hex,
  unpackEncryptedDrop,
} from "../lib/crypto/dropCrypto";
import { base64ToBytes, base64UrlToBytes, formatBytes, triggerDownload } from "../lib/format";

function isSafeImageMime(mime: string): boolean {
  return ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(mime);
}

function isSafeTextMime(mime: string, name: string): boolean {
  if (mime.startsWith("text/plain") || mime === "text/markdown" || mime === "application/json") {
    return true;
  }
  return /\.(txt|md|json|csv|log)$/i.test(name);
}

export default function ReceiveDropPage() {
  const { token = "" } = useParams();
  const [urlKey] = useState(() => window.location.hash.replace(/^#/, ""));
  const [meta, setMeta] = useState<PublicDropMeta | null>(null);
  const [decryptedMeta, setDecryptedMeta] = useState<DropMetadata | null>(null);
  const [password, setPassword] = useState("");
  const [passcode, setPasscode] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ label: string; percent: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [downloadedBytes, setDownloadedBytes] = useState<Uint8Array | null>(null);
  const [integrityStatus, setIntegrityStatus] = useState<"verified" | "mismatch" | "pending" | null>(
    null
  );
  const [preview, setPreview] = useState<
    | { kind: "image"; url: string }
    | { kind: "text"; content: string }
    | { kind: "pdf"; url: string }
    | null
  >(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    fetchDropMeta(token)
      .then(async (data) => {
        if (!active) return;
        setMeta(data);

        // In URL fragment mode, decrypt hidden filename/note immediately!
        if (data.encryptedMeta && data.encryptionMode === "url-fragment" && urlKey) {
          try {
            const masterKey = base64UrlToBytes(urlKey);
            const { metaKey } = await deriveDropSubkeys(masterKey);
            const revealed = await decryptDropMetadata(metaKey, data.encryptedMeta);
            if (active) setDecryptedMeta(revealed);
          } catch {
            if (active) setError("Could not unlock metadata — check that the full #key link was copied.");
          }
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Drop unavailable");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token, urlKey]);

  useEffect(() => {
    return () => {
      if (preview && "url" in preview) {
        URL.revokeObjectURL(preview.url);
      }
    };
  }, [preview]);

  const handleDownloadAndDecrypt = async () => {
    if (!meta) return;
    setBusy(true);
    setError(null);
    setProgress({ label: "Deriving decryption keys...", percent: 15 });

    try {
      let masterKey: Uint8Array;
      if (meta.encryptionMode === "password") {
        if (!password) throw new Error("Enter the sender's decryption password.");
        if (!meta.kdfSalt) throw new Error("Missing KDF salt on drop.");
        masterKey = await deriveArgon2Key(password, base64ToBytes(meta.kdfSalt), {
          memoryKiB: meta.kdfMemoryKiB ?? undefined,
          iterations: meta.kdfIterations ?? undefined,
        });
      } else {
        if (!urlKey) throw new Error("Missing decryption key in URL #fragment.");
        masterKey = base64UrlToBytes(urlKey);
      }

      const { contentKey, metaKey, authKeyHex } = await deriveDropSubkeys(masterKey);

      let resolvedMeta = decryptedMeta;
      if (!resolvedMeta && meta.encryptedMeta) {
        resolvedMeta = await decryptDropMetadata(metaKey, meta.encryptedMeta);
        setDecryptedMeta(resolvedMeta);
      }

      setProgress({ label: "Downloading encrypted chunks...", percent: 35 });
      const { bytes: cipherBytes, sha256Hash } = await downloadDropCiphertext(token, {
        passcode: meta.requiresPasscode ? passcode : undefined,
        authKey: meta.requiresAuthKey ? authKeyHex : undefined,
      });

      const computedHash = await sha256Hex(cipherBytes);
      if (sha256Hash) {
        setIntegrityStatus(computedHash === sha256Hash ? "verified" : "mismatch");
      } else {
        setIntegrityStatus("pending");
      }

      if (!meta.chunkNoncePrefix) {
        throw new Error("Drop is missing chunk nonce metadata.");
      }

      const plainBytes = await unpackEncryptedDrop(
        contentKey,
        base64ToBytes(meta.chunkNoncePrefix),
        cipherBytes,
        (pct) =>
          setProgress({
            label: "Decrypting & authenticating chunks locally...",
            percent: 45 + Math.round(pct * 0.5),
          })
      );

      setDownloadedBytes(plainBytes);
      const fileName = resolvedMeta?.name || "decrypted_file";
      const mime = resolvedMeta?.mime || "application/octet-stream";

      // Safe preview (never render HTML/SVG inline!)
      if (!resolvedMeta?.isBundle) {
        const copy = new Uint8Array(plainBytes.byteLength);
        copy.set(plainBytes);
        if (isSafeImageMime(mime)) {
          setPreview({ kind: "image", url: URL.createObjectURL(new Blob([copy], { type: mime })) });
        } else if (isSafeTextMime(mime, fileName) && plainBytes.byteLength <= 512 * 1024) {
          setPreview({ kind: "text", content: new TextDecoder().decode(plainBytes) });
        } else if (mime === "application/pdf") {
          setPreview({
            kind: "pdf",
            url: URL.createObjectURL(new Blob([copy], { type: "application/pdf" })),
          });
        }
      }

      setProgress({ label: "Decrypted safely!", percent: 100 });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Download or decryption failed");
    } finally {
      setBusy(false);
      setTimeout(() => setProgress(null), 1000);
    }
  };

  const handleSaveFull = () => {
    if (!downloadedBytes) return;
    const copy = new Uint8Array(downloadedBytes.byteLength);
    copy.set(downloadedBytes);
    triggerDownload(
      copy,
      decryptedMeta?.name || "decrypted_file",
      decryptedMeta?.mime || "application/octet-stream"
    );
  };

  const handleExtractSingle = async (entryName: string) => {
    if (!downloadedBytes) return;
    const extracted = await extractFileFromZip(downloadedBytes, entryName);
    const copy = new Uint8Array(extracted.byteLength);
    copy.set(extracted);
    const baseName = entryName.split("/").pop() || entryName;
    triggerDownload(copy, baseName);
  };

  if (loading) {
    return (
      <section className="card text-center text-sm text-muted">
        Loading encrypted drop metadata...
      </section>
    );
  }

  if (!meta) {
    return (
      <section className="card space-y-4 text-center">
        <p className="text-sm font-medium text-red-400">{error || "Drop unavailable"}</p>
        <Link to="/share" className="btn-secondary">
          Create a new Share Drop
        </Link>
      </section>
    );
  }

  const remaining =
    meta.maxDownloads !== null
      ? `${Math.max(0, meta.maxDownloads - meta.downloadCount)} left`
      : "Unlimited";

  return (
    <section className="card space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="badge-emerald">
              <Lock className="h-3 w-3" />
              Zero-Knowledge Drop
            </span>
            {meta.isBundle ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2 px-2.5 py-0.5 text-xs text-fg">
                <FileArchive className="h-3 w-3" />
                Bundle
              </span>
            ) : null}
          </div>
          {/* Always rendered as React JSX text — never innerHTML (prevents stored XSS) */}
          <h2 className="break-all text-lg font-semibold text-fg">
            {decryptedMeta?.name ?? "Encrypted file (unlock to reveal name)"}
          </h2>
          <p className="font-mono text-xs text-muted">
            Size: {formatBytes(decryptedMeta?.size ?? meta.sizeBytes)} · Downloads: {remaining} ·
            Expires: {new Date(meta.expiresAt).toLocaleString()}
          </p>
        </div>
      </div>

      {decryptedMeta?.note ? (
        <div className="rounded-xl border border-border bg-bg p-3.5 text-sm">
          <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted">
            Sender Note (Decrypted Locally)
          </p>
          <p className="whitespace-pre-wrap break-words text-fg">{decryptedMeta.note}</p>
        </div>
      ) : null}

      {!downloadedBytes ? (
        <div className="space-y-4">
          {meta.encryptionMode === "password" ? (
            <div>
              <label htmlFor="recv-password" className="mb-1.5 block text-xs font-medium text-muted">
                Decryption Password (Argon2id)
              </label>
              <input
                id="recv-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter sender's decryption password..."
                className="input"
              />
            </div>
          ) : null}

          {meta.requiresPasscode ? (
            <div>
              <label htmlFor="recv-passcode" className="mb-1.5 block text-xs font-medium text-muted">
                Server Access Passcode
              </label>
              <input
                id="recv-passcode"
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter server passcode..."
                className="input"
              />
            </div>
          ) : null}

          {progress ? <ProgressBar label={progress.label} percent={progress.percent} /> : null}

          <button
            type="button"
            className="btn-primary"
            disabled={busy}
            onClick={handleDownloadAndDecrypt}
          >
            <Download className="h-4 w-4" />
            {busy ? "Decrypting..." : "Download & Decrypt in Browser"}
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-500">
              <ShieldCheck className="h-4 w-4" />
              {integrityStatus === "verified"
                ? "Decrypted & ciphertext SHA-256 verified"
                : integrityStatus === "mismatch"
                  ? "Warning: server hash mismatch!"
                  : "Decrypted & authenticated with AES-256-GCM"}
            </span>
            <button type="button" className="btn-primary py-1.5 text-xs" onClick={handleSaveFull}>
              <Download className="h-3.5 w-3.5" />
              Save {decryptedMeta?.isBundle ? "Full ZIP" : "File"}
            </button>
          </div>

          {decryptedMeta?.isBundle && decryptedMeta.files?.length ? (
            <div className="rounded-xl border border-border bg-bg p-4">
              <p className="mb-2 text-xs font-semibold text-fg">
                Files inside bundle ({decryptedMeta.files.length})
              </p>
              <ul className="max-h-60 space-y-1.5 overflow-y-auto">
                {decryptedMeta.files.map((f) => (
                  <li
                    key={f.name}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs"
                  >
                    <span className="truncate font-mono text-fg">{f.name}</span>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="font-mono text-muted">{formatBytes(f.size)}</span>
                      <button
                        type="button"
                        className="btn-secondary px-2 py-1 text-[11px]"
                        onClick={() => handleExtractSingle(f.name)}
                      >
                        Extract
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {preview ? (
            <div className="space-y-2 rounded-xl border border-border bg-bg p-4">
              <p className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                <Eye className="h-3.5 w-3.5" />
                Safe In-Browser Preview
              </p>
              {preview.kind === "image" ? (
                <img
                  src={preview.url}
                  alt={decryptedMeta?.name || "Decrypted preview"}
                  className="max-h-96 rounded-lg object-contain"
                />
              ) : preview.kind === "text" ? (
                <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface p-3 font-mono text-xs text-fg">
                  {preview.content}
                </pre>
              ) : (
                <iframe
                  title="Decrypted PDF preview"
                  src={preview.url}
                  sandbox=""
                  className="h-96 w-full rounded-lg border border-border bg-white"
                />
              )}
            </div>
          ) : null}
        </div>
      )}

      {error ? (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3.5 text-xs text-red-400">
          {error}
        </div>
      ) : null}
    </section>
  );
}
