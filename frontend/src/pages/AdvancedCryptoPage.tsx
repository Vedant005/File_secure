import { useState } from "react";
import { Check, Copy, Download, FileSignature, Shield, ShieldCheck, Split } from "lucide-react";
import { Dropzone } from "../components/Dropzone";
import type { FileWithPath } from "../lib/crypto/bundle";
import { combineShares, splitSecret } from "../lib/crypto/shamir";
import {
  generateSigningKeypair,
  signFileBytes,
  verifyFileSignature,
  type DetachedSignature,
  type SigningKeypair,
  type SigningScheme,
} from "../lib/crypto/signing";
import { triggerDownload } from "../lib/format";

export default function AdvancedCryptoPage() {
  // Signing state
  const [scheme, setScheme] = useState<SigningScheme>("ed25519+ml-dsa-65");
  const [sigKeys, setSigKeys] = useState<SigningKeypair | null>(null);
  const [secretKeyInput, setSecretKeyInput] = useState("");
  const [verifyPubKey, setVerifyPubKey] = useState("");
  const [sigFiles, setSigFiles] = useState<FileWithPath[]>([]);
  const [sigJsonInput, setSigJsonInput] = useState("");
  const [sigResult, setSigResult] = useState<{ ok: boolean; text: string } | null>(null);

  // Shamir state
  const [shamirSecret, setShamirSecret] = useState("");
  const [totalShares, setTotalShares] = useState("5");
  const [threshold, setThreshold] = useState("3");
  const [generatedShares, setGeneratedShares] = useState<string[]>([]);
  const [recoverInput, setRecoverInput] = useState("");
  const [recoveredText, setRecoveredText] = useState<string | null>(null);
  const [shamirError, setShamirError] = useState<string | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const handleGenSigningKeys = async () => {
    const kp = await generateSigningKeypair(scheme);
    setSigKeys(kp);
    setSecretKeyInput(kp.secretKey);
    setVerifyPubKey(kp.publicKey);
    setSigResult({ ok: true, text: `Generated ${scheme} signing keypair.` });
  };

  const handleSignFile = async () => {
    if (sigFiles.length === 0 || !secretKeyInput.trim()) {
      setSigResult({ ok: false, text: "Select a file and provide a signing secret key." });
      return;
    }
    try {
      const f = sigFiles[0].file;
      const bytes = new Uint8Array(await f.arrayBuffer());
      const doc = await signFileBytes(bytes, f.name, secretKeyInput);
      const json = JSON.stringify(doc, null, 2);
      setSigJsonInput(json);
      triggerDownload(json, `${f.name}.sig.json`, "application/json");
      setSigResult({
        ok: true,
        text: `Signed ${f.name} (${doc.scheme}). Detached signature downloaded.`,
      });
    } catch (err) {
      setSigResult({ ok: false, text: err instanceof Error ? err.message : "Signing failed" });
    }
  };

  const handleVerifyFile = async () => {
    if (sigFiles.length === 0 || !sigJsonInput.trim()) {
      setSigResult({ ok: false, text: "Select the original file and paste its .sig.json." });
      return;
    }
    try {
      const doc = JSON.parse(sigJsonInput) as DetachedSignature;
      const bytes = new Uint8Array(await sigFiles[0].file.arrayBuffer());
      const res = await verifyFileSignature(bytes, doc, verifyPubKey || undefined);
      setSigResult(
        res.valid
          ? { ok: true, text: `VALID ${doc.scheme} signature! SHA-256: ${res.computedSha256}` }
          : { ok: false, text: `INVALID: ${res.reason}` }
      );
    } catch (err) {
      setSigResult({ ok: false, text: err instanceof Error ? err.message : "Verification failed" });
    }
  };

  const handleSplit = () => {
    setShamirError(null);
    setRecoveredText(null);
    try {
      const shares = splitSecret(
        new TextEncoder().encode(shamirSecret),
        Number(totalShares),
        Number(threshold)
      );
      setGeneratedShares(shares);
    } catch (err) {
      setShamirError(err instanceof Error ? err.message : "Split failed");
    }
  };

  const handleRecover = () => {
    setShamirError(null);
    try {
      const lines = recoverInput
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const secret = combineShares(lines);
      setRecoveredText(new TextDecoder().decode(secret));
    } catch (err) {
      setRecoveredText(null);
      setShamirError(err instanceof Error ? err.message : "Recovery failed");
    }
  };

  const copyShare = async (share: string, idx: number) => {
    await navigator.clipboard?.writeText(share).catch(() => undefined);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 1500);
  };

  return (
    <div className="space-y-6">
      {/* FILE SIGNING & VERIFICATION */}
      <section className="card space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <FileSignature className="h-5 w-5 text-accent" />
              <h2 className="text-lg font-semibold text-fg">
                Detached File Signing (Ed25519 + PQ ML-DSA-65)
              </h2>
            </div>
            <p className="text-xs text-muted">
              Prove file authenticity and origin offline. Hybrid mode requires both classical Ed25519 and post-quantum ML-DSA-65 (FIPS 204) to verify.
            </p>
          </div>
          <div className="flex gap-2">
            <select
              value={scheme}
              onChange={(e) => setScheme(e.target.value as SigningScheme)}
              className="input w-auto py-1.5 text-xs"
            >
              <option value="ed25519+ml-dsa-65">Hybrid PQ (Ed25519 + ML-DSA-65)</option>
              <option value="ed25519">Classical Ed25519</option>
            </select>
            <button type="button" className="btn-secondary py-1.5 text-xs" onClick={handleGenSigningKeys}>
              <Shield className="h-3.5 w-3.5 text-emerald-500" />
              Generate Keypair
            </button>
          </div>
        </div>

        {sigKeys ? (
          <div className="flex flex-wrap gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs">
            <button
              type="button"
              className="btn-secondary py-1 text-xs"
              onClick={() => triggerDownload(sigKeys.publicKey, `signing-public-${Date.now()}.txt`, "text/plain")}
            >
              <Download className="h-3.5 w-3.5" />
              Download Public Key
            </button>
            <button
              type="button"
              className="btn-secondary py-1 text-xs"
              onClick={() => triggerDownload(sigKeys.secretKey, `signing-secret-${Date.now()}.txt`, "text/plain")}
            >
              <Download className="h-3.5 w-3.5" />
              Download Secret Key
            </button>
          </div>
        ) : null}

        <Dropzone
          multiple={false}
          allowFolders={false}
          title="Drop a file to sign or verify"
          subtitle="Runs completely offline inside your browser."
          items={sigFiles}
          onChange={setSigFiles}
        />

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="sig-sk" className="mb-1.5 block text-xs font-medium text-muted">
              Secret Signing Key (for signing)
            </label>
            <textarea
              id="sig-sk"
              value={secretKeyInput}
              onChange={(e) => setSecretKeyInput(e.target.value)}
              placeholder="fs-sec-hyb:... or fs-sec-ed:..."
              className="input min-h-[76px] font-mono text-[11px]"
            />
          </div>
          <div>
            <label htmlFor="sig-pk" className="mb-1.5 block text-xs font-medium text-muted">
              Expected Sender Public Key (optional pin for verification)
            </label>
            <textarea
              id="sig-pk"
              value={verifyPubKey}
              onChange={(e) => setVerifyPubKey(e.target.value)}
              placeholder="fs-pub-hyb:... or fs-pub-ed:..."
              className="input min-h-[76px] font-mono text-[11px]"
            />
          </div>
        </div>

        <div>
          <label htmlFor="sig-json" className="mb-1.5 block text-xs font-medium text-muted">
            Detached Signature JSON (`.sig.json`)
          </label>
          <textarea
            id="sig-json"
            value={sigJsonInput}
            onChange={(e) => setSigJsonInput(e.target.value)}
            placeholder="Generated after signing, or paste a .sig.json to verify..."
            className="input min-h-[110px] font-mono text-[11px]"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" onClick={handleSignFile}>
            <FileSignature className="h-4 w-4" />
            Sign File
          </button>
          <button type="button" className="btn-secondary" onClick={handleVerifyFile}>
            <ShieldCheck className="h-4 w-4" />
            Verify Signature
          </button>
        </div>

        {sigResult ? (
          <div
            className={`rounded-xl border p-3.5 font-mono text-xs break-all ${
              sigResult.ok
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-500"
                : "border-red-500/40 bg-red-500/10 text-red-400"
            }`}
          >
            {sigResult.text}
          </div>
        ) : null}
      </section>

      {/* SHAMIR'S SECRET SHARING */}
      <section className="card space-y-5">
        <div>
          <div className="flex items-center gap-2">
            <Split className="h-5 w-5 text-accent" />
            <h2 className="text-lg font-semibold text-fg">
              Shamir&apos;s Secret Sharing (K-of-N Split)
            </h2>
          </div>
          <p className="text-xs text-muted">
            Split a password, recovery phrase, or key into <span className="font-mono text-fg">N</span> shares requiring any{" "}
            <span className="font-mono text-fg">K</span> shares to reconstruct it. Fewer than K shares reveal zero information.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-4">
          <div className="md:col-span-2">
            <label htmlFor="shamir-secret" className="mb-1.5 block text-xs font-medium text-muted">
              Secret to Split
            </label>
            <input
              id="shamir-secret"
              type="password"
              value={shamirSecret}
              onChange={(e) => setShamirSecret(e.target.value)}
              placeholder="Enter passphrase or recovery key..."
              className="input font-mono text-xs"
            />
          </div>
          <div>
            <label htmlFor="shamir-n" className="mb-1.5 block text-xs font-medium text-muted">
              Total Shares (N)
            </label>
            <input
              id="shamir-n"
              type="number"
              min={2}
              max={255}
              value={totalShares}
              onChange={(e) => setTotalShares(e.target.value)}
              className="input"
            />
          </div>
          <div>
            <label htmlFor="shamir-k" className="mb-1.5 block text-xs font-medium text-muted">
              Required (K)
            </label>
            <input
              id="shamir-k"
              type="number"
              min={2}
              max={255}
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
              className="input"
            />
          </div>
        </div>

        <button type="button" className="btn-primary" onClick={handleSplit}>
          <Split className="h-4 w-4" />
          Generate Shares
        </button>

        {generatedShares.length > 0 ? (
          <ul className="space-y-2">
            {generatedShares.map((s, idx) => (
              <li
                key={idx}
                className="flex items-center justify-between gap-2 rounded-xl border border-border bg-bg px-3 py-2"
              >
                <span className="text-[11px] font-medium text-muted">#{idx + 1}</span>
                <code className="flex-1 truncate font-mono text-xs text-fg">{s}</code>
                <button
                  type="button"
                  className="btn-secondary px-2 py-1 text-xs"
                  onClick={() => void copyShare(s, idx)}
                >
                  {copiedIdx === idx ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        <div className="space-y-3 border-t border-border pt-4">
          <label htmlFor="shamir-recover" className="block text-xs font-medium text-muted">
            Recover Secret (paste at least K shares, one per line)
          </label>
          <textarea
            id="shamir-recover"
            value={recoverInput}
            onChange={(e) => setRecoverInput(e.target.value)}
            placeholder={"FSS1:3:1:...:abcd\nFSS1:3:3:...:ef01\nFSS1:3:5:...:2345"}
            className="input min-h-[100px] font-mono text-xs"
          />
          <button type="button" className="btn-secondary" onClick={handleRecover}>
            Recover Secret
          </button>
          {recoveredText !== null ? (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 font-mono text-xs text-emerald-500 break-all">
              Recovered: {recoveredText}
            </div>
          ) : null}
          {shamirError ? (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-400">
              {shamirError}
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
