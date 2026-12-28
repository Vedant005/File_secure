import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { CheckCircle2, Lock, Shield, Upload } from "lucide-react";
import { Dropzone } from "../components/Dropzone";
import { PasswordInput } from "../components/PasswordInput";
import { ProgressBar } from "../components/ProgressBar";
import {
  fetchFileRequest,
  submitToFileRequest,
  type FileRequestMeta,
} from "../lib/api";
import { encryptWithAge } from "../lib/crypto/age";
import { type FileWithPath, packFilesToZip } from "../lib/crypto/bundle";

export default function ReceiveRequestPage() {
  const { token = "" } = useParams();
  const [meta, setMeta] = useState<FileRequestMeta | null>(null);
  const [items, setItems] = useState<FileWithPath[]>([]);
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ label: string; percent: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let active = true;
    fetchFileRequest(token)
      .then((data) => {
        if (active) setMeta(data);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "File request unavailable");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const handleSubmit = async () => {
    if (!meta || items.length === 0) return;
    if (!meta.recipientPublicKey && !password) {
      setError("Enter an encryption password before uploading.");
      return;
    }

    setBusy(true);
    setError(null);
    setProgress({ label: "Preparing files locally...", percent: 15 });

    try {
      const isBundle = items.length > 1;
      let plain: Uint8Array;
      let filename: string;

      if (isBundle) {
        const packed = await packFilesToZip(items, (p) =>
          setProgress({ label: "Bundling files into ZIP...", percent: 10 + p * 0.35 })
        );
        plain = packed.bytes;
        filename = `submission-${items.length}-files.zip.age`;
      } else {
        plain = new Uint8Array(await items[0].file.arrayBuffer());
        filename = `${items[0].file.name}.age`;
      }

      setProgress({
        label: meta.recipientPublicKey
          ? "Encrypting to recipient's Post-Quantum public key..."
          : "Encrypting with password (standard age)...",
        percent: 60,
      });

      const encrypted = await encryptWithAge(plain, {
        recipient: meta.recipientPublicKey ?? undefined,
        password: meta.recipientPublicKey ? undefined : password,
      });

      const copy = new Uint8Array(encrypted.byteLength);
      copy.set(encrypted);

      setProgress({ label: "Uploading encrypted file...", percent: 85 });
      const form = new FormData();
      form.append("file", new Blob([copy], { type: "application/octet-stream" }), "encrypted.bin");
      form.append("encryptionMode", "age");
      form.append("isBundle", isBundle ? "true" : "false");
      form.append("originalFilename", filename);

      await submitToFileRequest(token, form);
      setProgress({ label: "Submitted!", percent: 100 });
      setDone(true);
      setItems([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
      setTimeout(() => setProgress(null), 1000);
    }
  };

  if (loading) {
    return <section className="card text-center text-sm text-muted">Loading file request...</section>;
  }

  if (!meta) {
    return (
      <section className="card text-center text-sm text-red-400">
        {error || "This file request is unavailable."}
      </section>
    );
  }

  if (done) {
    return (
      <section className="card space-y-3 text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" />
        <h2 className="text-lg font-semibold text-fg">Encrypted File Submitted</h2>
        <p className="text-xs text-muted">
          Your file was encrypted inside your browser before uploading. Only the recipient can unlock it.
        </p>
        <button type="button" className="btn-secondary" onClick={() => setDone(false)}>
          Send Another File
        </button>
      </section>
    );
  }

  return (
    <section className="card space-y-5">
      <div className="space-y-1">
        <span className="badge-emerald">
          {meta.recipientPublicKey ? <Shield className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
          {meta.recipientPublicKey
            ? "Post-Quantum Public-Key Dropbox"
            : "Encrypted File Request"}
        </span>
        <h2 className="text-lg font-semibold text-fg">{meta.label}</h2>
        <p className="font-mono text-xs text-muted">
          Submissions: {meta.submissionCount}
          {meta.maxSubmissions ? ` / ${meta.maxSubmissions}` : ""} · Expires:{" "}
          {new Date(meta.expiresAt).toLocaleString()}
        </p>
      </div>

      {!meta.recipientPublicKey ? (
        <PasswordInput
          id="dropbox-pw"
          label="Encryption Password (share with recipient separately)"
          value={password}
          onChange={setPassword}
        />
      ) : null}

      <Dropzone
        title="Drop files or a folder to send securely"
        subtitle="Encrypted in your browser before uploading. Zero sign-up required."
        items={items}
        onChange={setItems}
      />

      {progress ? <ProgressBar label={progress.label} percent={progress.percent} /> : null}

      <button
        type="button"
        className="btn-primary"
        disabled={busy || items.length === 0}
        onClick={handleSubmit}
      >
        <Upload className="h-4 w-4" />
        {busy ? "Encrypting & Uploading..." : "Encrypt & Submit Securely"}
      </button>

      {error ? (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-400">
          {error}
        </div>
      ) : null}
    </section>
  );
}
