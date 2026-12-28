import { useState } from "react";
import { Download, Key, Lock, Shield, Unlock } from "lucide-react";
import { Dropzone } from "../components/Dropzone";
import { PasswordInput } from "../components/PasswordInput";
import { ProgressBar } from "../components/ProgressBar";
import {
  decryptWithAge,
  encryptWithAge,
  generateAgeKeypair,
} from "../lib/crypto/age";
import { type FileWithPath, packFilesToZip } from "../lib/crypto/bundle";
import { stripImageExif } from "../lib/crypto/exif";
import { formatBytes, triggerDownload } from "../lib/format";

type Mode = "encrypt" | "decrypt";
type AuthMethod = "passphrase" | "pq-keypair";

export default function EncryptPage() {
  const [mode, setMode] = useState<Mode>("encrypt");
  const [authMethod, setAuthMethod] = useState<AuthMethod>("passphrase");
  const [items, setItems] = useState<FileWithPath[]>([]);
  const [password, setPassword] = useState("");
  const [keyfile, setKeyfile] = useState<File | null>(null);
  const [recipient, setRecipient] = useState("");
  const [identity, setIdentity] = useState("");
  const [generatedKeys, setGeneratedKeys] = useState<{
    recipient: string;
    identity: string;
  } | null>(null);
  const [bundleAsZip, setBundleAsZip] = useState(false);
  const [stripExif, setStripExif] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ label: string; percent: number } | null>(null);
  const [status, setStatus] = useState<{ type: "ok" | "err"; lines: string[] } | null>(null);

  const handleGenerateKeyfile = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    triggerDownload(bytes, `file-secure-${Date.now()}.key`);
    setStatus({
      type: "ok",
      lines: ["Generated and downloaded a 256-bit .key file. Store it safely!"],
    });
  };

  const handleGeneratePqKeypair = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const kp = await generateAgeKeypair();
      setGeneratedKeys(kp);
      setRecipient(kp.recipient);
      setStatus({
        type: "ok",
        lines: [
          "Generated hybrid Post-Quantum keypair (ML-KEM-768 + X25519 via age).",
          "Save your private identity key offline before encrypting files!",
        ],
      });
    } catch (err) {
      setStatus({
        type: "err",
        lines: [err instanceof Error ? err.message : "Key generation failed."],
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRun = async () => {
    if (items.length === 0) return;
    setBusy(true);
    setStatus(null);
    setProgress({ label: "Preparing...", percent: 5 });

    try {
      const keyfileBytes = keyfile ? new Uint8Array(await keyfile.arrayBuffer()) : null;
      const results: string[] = [];

      if (mode === "encrypt") {
        if (bundleAsZip && items.length > 1) {
          setProgress({ label: "Bundling files into ZIP...", percent: 25 });
          const packed = await packFilesToZip(items, (p) =>
            setProgress({ label: "Bundling files into ZIP...", percent: 15 + p * 0.45 })
          );
          setProgress({ label: "Encrypting with standard age...", percent: 75 });
          const out = await encryptWithAge(packed.bytes, {
            password: authMethod === "passphrase" ? password : undefined,
            keyfileBytes: authMethod === "passphrase" ? keyfileBytes : null,
            recipient: authMethod === "pq-keypair" ? recipient : undefined,
          });
          const outName = `bundle-${Date.now()}.zip.age`;
          triggerDownload(out, outName);
          results.push(`${outName} (${formatBytes(out.byteLength)}, ${items.length} files)`);
        } else {
          for (let i = 0; i < items.length; i++) {
            const item = items[i];
            setProgress({
              label: `Encrypting ${item.file.name} (${i + 1}/${items.length})...`,
              percent: Math.round(((i + 0.3) / items.length) * 100),
            });
            const raw = stripExif
              ? await stripImageExif(item.file)
              : new Uint8Array(await item.file.arrayBuffer());
            const out = await encryptWithAge(raw, {
              password: authMethod === "passphrase" ? password : undefined,
              keyfileBytes: authMethod === "passphrase" ? keyfileBytes : null,
              recipient: authMethod === "pq-keypair" ? recipient : undefined,
            });
            const outName = `${item.file.name}.age`;
            triggerDownload(out, outName);
            results.push(`${outName} (${formatBytes(out.byteLength)})`);
            setProgress({
              label: `Encrypted ${item.file.name}`,
              percent: Math.round(((i + 1) / items.length) * 100),
            });
          }
        }
        setStatus({
          type: "ok",
          lines: [
            "Done locally — 0 bytes uploaded to any server (compatible with official age CLI):",
            ...results.map((r) => `• ${r}`),
          ],
        });
      } else {
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          setProgress({
            label: `Decrypting ${item.file.name} (${i + 1}/${items.length})...`,
            percent: Math.round(((i + 0.3) / items.length) * 100),
          });
          const raw = new Uint8Array(await item.file.arrayBuffer());
          const out = await decryptWithAge(raw, {
            password: authMethod === "passphrase" ? password : undefined,
            keyfileBytes: authMethod === "passphrase" ? keyfileBytes : null,
            identity: authMethod === "pq-keypair" ? identity : undefined,
          });
          const outName = item.file.name.replace(/\.age$/i, "") || `decrypted-${item.file.name}`;
          triggerDownload(out, outName);
          results.push(`${outName} (${formatBytes(out.byteLength)})`);
          setProgress({
            label: `Decrypted ${item.file.name}`,
            percent: Math.round(((i + 1) / items.length) * 100),
          });
        }
        setStatus({
          type: "ok",
          lines: ["Decrypted locally (0 bytes uploaded):", ...results.map((r) => `• ${r}`)],
        });
      }
    } catch (err) {
      setStatus({
        type: "err",
        lines: [err instanceof Error ? err.message : "Operation failed. Check credentials."],
      });
    } finally {
      setBusy(false);
      setTimeout(() => setProgress(null), 1200);
    }
  };

  return (
    <section className="card space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-fg">
            Local Encrypt &amp; Decrypt (<span className="font-mono">.age</span>)
          </h2>
          <p className="text-xs text-muted">
            100% client-side. Files never leave your browser and can also be unlocked with the official{" "}
            <span className="font-mono text-fg">age</span> CLI.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-border bg-bg p-1">
          <button
            type="button"
            onClick={() => setMode("encrypt")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              mode === "encrypt" ? "bg-accent text-white" : "text-muted hover:text-fg"
            }`}
          >
            <Lock className="h-3.5 w-3.5" />
            Encrypt
          </button>
          <button
            type="button"
            onClick={() => setMode("decrypt")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              mode === "decrypt" ? "bg-accent text-white" : "text-muted hover:text-fg"
            }`}
          >
            <Unlock className="h-3.5 w-3.5" />
            Decrypt
          </button>
        </div>
      </div>

      <div className="inline-flex rounded-xl border border-border bg-surface-2 p-1 text-xs">
        <button
          type="button"
          onClick={() => setAuthMethod("passphrase")}
          className={`rounded-lg px-3 py-1.5 font-medium transition ${
            authMethod === "passphrase" ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg"
          }`}
        >
          Password / Keyfile (2FA)
        </button>
        <button
          type="button"
          onClick={() => setAuthMethod("pq-keypair")}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
            authMethod === "pq-keypair" ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg"
          }`}
        >
          <Shield className="h-3.5 w-3.5 text-emerald-500" />
          Post-Quantum Public Key
        </button>
      </div>

      {authMethod === "passphrase" ? (
        <div className="grid gap-4 md:grid-cols-2">
          <PasswordInput
            id="local-password"
            label="Password (optional if using Keyfile)"
            value={password}
            onChange={setPassword}
            showGenerator={mode === "encrypt"}
            showStrength={mode === "encrypt"}
          />
          <div className="space-y-1.5">
            <label htmlFor="local-keyfile" className="block text-xs font-medium text-muted">
              Optional Keyfile (2FA Encryption)
            </label>
            <div className="flex gap-2">
              <input
                id="local-keyfile"
                type="file"
                onChange={(e) => setKeyfile(e.target.files?.[0] ?? null)}
                className="input py-2 text-xs file:mr-2 file:rounded-lg file:border-0 file:bg-surface-2 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-fg"
              />
              {mode === "encrypt" ? (
                <button
                  type="button"
                  className="btn-secondary shrink-0 px-3 text-xs"
                  onClick={handleGenerateKeyfile}
                >
                  <Key className="h-3.5 w-3.5" />
                  New .key
                </button>
              ) : null}
            </div>
            <p className="text-[11px] text-muted">
              Combine a password + .key file for two-factor file protection.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-3 rounded-xl border border-border bg-bg p-4">
          {mode === "encrypt" ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="pq-recipient" className="text-xs font-medium text-muted">
                  Recipient Public Key (<span className="font-mono text-fg">age1pq1...</span>)
                </label>
                <button
                  type="button"
                  className="btn-secondary py-1.5 text-xs"
                  onClick={handleGeneratePqKeypair}
                  disabled={busy}
                >
                  <Shield className="h-3.5 w-3.5 text-emerald-500" />
                  Generate PQ Keypair
                </button>
              </div>
              <input
                id="pq-recipient"
                type="text"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                placeholder="age1pq1..."
                className="input font-mono text-xs"
              />
              {generatedKeys ? (
                <div className="space-y-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs">
                  <p className="font-medium text-emerald-500">
                    New hybrid Post-Quantum keypair generated (ML-KEM-768 + X25519)
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-[11px] text-muted">
                      Private: {generatedKeys.identity.slice(0, 32)}...
                    </span>
                    <button
                      type="button"
                      className="btn-secondary py-1 text-[11px]"
                      onClick={() =>
                        triggerDownload(
                          `${generatedKeys.identity}\n`,
                          `age-pq-identity-${Date.now()}.txt`,
                          "text/plain"
                        )
                      }
                    >
                      <Download className="h-3 w-3" />
                      Download Private Key
                    </button>
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            <div className="space-y-1.5">
              <label htmlFor="pq-identity" className="text-xs font-medium text-muted">
                Your Private Identity Key (<span className="font-mono text-fg">AGE-SECRET-KEY-PQ-1...</span>)
              </label>
              <textarea
                id="pq-identity"
                value={identity}
                onChange={(e) => setIdentity(e.target.value)}
                placeholder="AGE-SECRET-KEY-PQ-1..."
                className="input min-h-[84px] font-mono text-xs"
              />
            </div>
          )}
        </div>
      )}

      <Dropzone
        title={
          mode === "encrypt"
            ? "Drop files or an entire folder to encrypt"
            : "Drop one or more .age files to decrypt"
        }
        subtitle="Processed locally in your browser. Zero network upload."
        items={items}
        onChange={setItems}
        allowFolders={mode === "encrypt"}
      />

      {mode === "encrypt" ? (
        <div className="flex flex-wrap gap-5 text-xs text-fg">
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={stripExif}
              onChange={(e) => setStripExif(e.target.checked)}
              className="rounded border-border accent-accent"
            />
            Strip image EXIF / GPS metadata before encrypting
          </label>
          {items.length > 1 ? (
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={bundleAsZip}
                onChange={(e) => setBundleAsZip(e.target.checked)}
                className="rounded border-border accent-accent"
              />
              Bundle all files into one encrypted ZIP (.zip.age)
            </label>
          ) : null}
        </div>
      ) : null}

      {progress ? <ProgressBar label={progress.label} percent={progress.percent} /> : null}

      <button
        type="button"
        className="btn-primary"
        disabled={busy || items.length === 0}
        onClick={handleRun}
      >
        {mode === "encrypt" ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
        {busy
          ? "Working locally..."
          : mode === "encrypt"
            ? "Encrypt Locally"
            : "Decrypt Locally"}
      </button>

      {status ? (
        <div
          className={`space-y-1 rounded-xl border p-4 text-xs ${
            status.type === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-fg"
              : "border-red-500/40 bg-red-500/10 text-red-400"
          }`}
        >
          {status.lines.map((line, i) => (
            <p key={i} className="break-all font-mono">
              {line}
            </p>
          ))}
        </div>
      ) : null}
    </section>
  );
}
