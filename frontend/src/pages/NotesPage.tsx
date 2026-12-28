import { useState } from "react";
import { Check, Copy, Lock, Share2, Unlock } from "lucide-react";
import { PasswordInput } from "../components/PasswordInput";
import { QRCodeModal } from "../components/QRCodeModal";
import { uploadEncryptedDrop } from "../lib/api";
import { decryptWithAge, encryptWithAge } from "../lib/crypto/age";
import {
  DEFAULT_CHUNK_SIZE,
  deriveDropSubkeys,
  encryptDropMetadata,
  generateMasterKey,
  generateNoncePrefix,
  packEncryptedDrop,
} from "../lib/crypto/dropCrypto";
import { bytesToBase64, bytesToBase64Url } from "../lib/format";
import { saveDrop } from "../lib/storage/myDrops";

export default function NotesPage() {
  const [password, setPassword] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ type: "ok" | "err"; message: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);

  const handleEncryptLocal = async () => {
    setBusy(true);
    setStatus(null);
    try {
      if (!password) throw new Error("Enter a password first.");
      const bytes = new TextEncoder().encode(text);
      const armored = await encryptWithAge(bytes, { password, armor: true });
      setText(new TextDecoder().decode(armored));
      setStatus({ type: "ok", message: "Encrypted locally into standard ASCII-armored .age text." });
    } catch (err) {
      setStatus({ type: "err", message: err instanceof Error ? err.message : "Encryption failed" });
    } finally {
      setBusy(false);
    }
  };

  const handleDecryptLocal = async () => {
    setBusy(true);
    setStatus(null);
    try {
      if (!password) throw new Error("Enter a password first.");
      const bytes = new TextEncoder().encode(text.trim());
      const dec = await decryptWithAge(bytes, { password });
      setText(new TextDecoder().decode(dec));
      setStatus({ type: "ok", message: "Decrypted locally in your browser." });
    } catch (err) {
      setStatus({ type: "err", message: err instanceof Error ? err.message : "Decryption failed" });
    } finally {
      setBusy(false);
    }
  };

  const handleShareBurnNote = async () => {
    if (!text.trim()) {
      setStatus({ type: "err", message: "Write a secret note first." });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const plain = new TextEncoder().encode(text);
      const masterKey = generateMasterKey();
      const noncePrefix = generateNoncePrefix();
      const { contentKey, metaKey, authKeyHash } = await deriveDropSubkeys(masterKey);
      const encryptedMeta = await encryptDropMetadata(metaKey, {
        name: "secret-note.txt",
        mime: "text/plain",
        size: plain.byteLength,
        isBundle: false,
      });
      const packed = await packEncryptedDrop(contentKey, noncePrefix, plain, DEFAULT_CHUNK_SIZE);
      const copy = new Uint8Array(packed.byteLength);
      copy.set(packed);

      const form = new FormData();
      form.append("file", new Blob([copy], { type: "application/octet-stream" }), "encrypted.bin");
      form.append("encryptedMeta", encryptedMeta);
      form.append("encryptionMode", "url-fragment");
      form.append("isBundle", "false");
      form.append("chunkNoncePrefix", bytesToBase64(noncePrefix));
      form.append("chunkSize", String(DEFAULT_CHUNK_SIZE));
      form.append("authKeyHash", authKeyHash);
      form.append("ttlMinutes", "1440");
      form.append("maxDownloads", "1");
      form.append("isClientEncrypted", "true");

      const data = await uploadEncryptedDrop(form);
      const url = `${window.location.origin}${data.sharePath}#${bytesToBase64Url(masterKey)}`;
      setShareUrl(url);
      saveDrop({
        token: data.token,
        deleteToken: data.deleteToken,
        shareUrl: url,
        label: "secret-note.txt",
        encryptionMode: "url-fragment",
        isBundle: false,
        sizeBytes: data.sizeBytes,
        expiresAt: data.expiresAt,
        maxDownloads: 1,
        createdAt: new Date().toISOString(),
      });
      setStatus({ type: "ok", message: "Burn-after-reading note link created!" });
    } catch (err) {
      setStatus({ type: "err", message: err instanceof Error ? err.message : "Share failed" });
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async (val: string) => {
    await navigator.clipboard?.writeText(val).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <section className="card space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-fg">Secret Text &amp; Notes</h2>
        <p className="text-xs text-muted">
          Encrypt sensitive snippets locally into copyable ASCII-armored <span className="font-mono text-fg">age</span> text, or create a one-time burn-after-reading link.
        </p>
      </div>

      <PasswordInput
        id="note-password"
        label="Password (for local armored encrypt / decrypt)"
        value={password}
        onChange={setPassword}
      />

      <div>
        <label htmlFor="note-body" className="mb-1.5 block text-xs font-medium text-muted">
          Secret Note or Armored Ciphertext
        </label>
        <textarea
          id="note-body"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Type secret text, API keys, or paste -----BEGIN AGE ENCRYPTED FILE-----..."
          className="input min-h-[180px] font-mono text-xs"
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={busy} onClick={handleEncryptLocal}>
          <Lock className="h-4 w-4" />
          Encrypt Locally
        </button>
        <button type="button" className="btn-secondary" disabled={busy} onClick={handleDecryptLocal}>
          <Unlock className="h-4 w-4" />
          Decrypt Locally
        </button>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => handleCopy(text)}>
          {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
          Copy Box
        </button>
        <button type="button" className="btn-secondary" disabled={busy} onClick={handleShareBurnNote}>
          <Share2 className="h-4 w-4" />
          Share as Burn-After-Reading Link
        </button>
      </div>

      {status ? (
        <div
          className={`rounded-xl border p-3.5 text-xs ${
            status.type === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-500"
              : "border-red-500/40 bg-red-500/10 text-red-400"
          }`}
        >
          {status.message}
        </div>
      ) : null}

      {shareUrl ? (
        <div className="flex flex-wrap gap-2 rounded-xl border border-border bg-bg p-3">
          <input type="text" readOnly value={shareUrl} className="input flex-1 font-mono text-xs" />
          <button type="button" className="btn-secondary text-xs" onClick={() => handleCopy(shareUrl)}>
            Copy Link
          </button>
          <button type="button" className="btn-secondary text-xs" onClick={() => setQrOpen(true)}>
            QR
          </button>
        </div>
      ) : null}

      <QRCodeModal open={qrOpen} url={shareUrl ?? ""} onClose={() => setQrOpen(false)} />
    </section>
  );
}
