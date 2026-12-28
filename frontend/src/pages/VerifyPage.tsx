import { useState } from "react";
import { Check, Copy, ShieldAlert, ShieldCheck } from "lucide-react";
import { Dropzone } from "../components/Dropzone";
import type { FileWithPath } from "../lib/crypto/bundle";
import { sha256Hex } from "../lib/crypto/dropCrypto";

export default function VerifyPage() {
  const [items, setItems] = useState<FileWithPath[]>([]);
  const [hash, setHash] = useState("");
  const [expected, setExpected] = useState("");
  const [copied, setCopied] = useState(false);

  const handleSelect = async (next: FileWithPath[]) => {
    setItems(next);
    if (next.length === 0) {
      setHash("");
      return;
    }
    const buf = await next[0].file.arrayBuffer();
    const digest = await sha256Hex(buf);
    setHash(digest);
  };

  const trimmedExpected = expected.trim().toLowerCase();
  const isMatch = Boolean(hash && trimmedExpected && hash === trimmedExpected);
  const isMismatch = Boolean(hash && trimmedExpected && hash !== trimmedExpected);

  const copyHash = async () => {
    if (!hash) return;
    await navigator.clipboard?.writeText(hash).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <section className="card space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-fg">Local SHA-256 Integrity Verifier</h2>
        <p className="text-xs text-muted">
          Compute and verify file checksums directly in your browser. Zero bytes uploaded.
        </p>
      </div>

      <Dropzone
        multiple={false}
        allowFolders={false}
        title="Drop a file to compute its SHA-256 checksum"
        subtitle="Runs completely offline inside your browser."
        items={items}
        onChange={handleSelect}
      />

      <div>
        <label htmlFor="expected-sha" className="mb-1.5 block text-xs font-medium text-muted">
          Expected SHA-256 Checksum (optional)
        </label>
        <input
          id="expected-sha"
          type="text"
          value={expected}
          onChange={(e) => setExpected(e.target.value)}
          placeholder="Paste expected 64-character hex digest..."
          className="input font-mono text-xs"
        />
      </div>

      {hash ? (
        <div
          className={`space-y-3 rounded-xl border p-4 ${
            isMismatch
              ? "border-red-500/40 bg-red-500/10"
              : "border-emerald-500/40 bg-emerald-500/10"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                isMismatch ? "text-red-400" : "text-emerald-500"
              }`}
            >
              {isMismatch ? (
                <>
                  <ShieldAlert className="h-4 w-4" />
                  MISMATCH against expected checksum!
                </>
              ) : isMatch ? (
                <>
                  <ShieldCheck className="h-4 w-4" />
                  Exact MATCH verified!
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4" />
                  Computed SHA-256 Digest
                </>
              )}
            </span>
            <button type="button" className="btn-secondary py-1 text-xs" onClick={copyHash}>
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="break-all rounded-lg bg-bg p-3 font-mono text-xs text-fg">{hash}</p>
        </div>
      ) : null}
    </section>
  );
}
