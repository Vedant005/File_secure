import { useState } from "react";
import { CheckCircle2, Download, Key, Lock, Shield, Unlock } from "lucide-react";
import { Dropzone } from "../components/Dropzone";
import { PasswordInput } from "../components/PasswordInput";
import { ProgressBar } from "../components/ProgressBar";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../components/ui/card";
import { Input, Label, Separator, Textarea } from "../components/ui/input";
import {
  decryptWithAge,
  encryptWithAge,
  generateAgeKeypair,
} from "../lib/crypto/age";
import { type FileWithPath, packFilesToZip } from "../lib/crypto/bundle";
import { stripImageExif } from "../lib/crypto/exif";
import { formatBytes, triggerDownload } from "../lib/format";
import { cn } from "../lib/utils";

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
            "Done locally — 0 bytes uploaded (compatible with official age CLI):",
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
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Main Bento Dropzone Tile */}
      <Card className="lg:col-span-8">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <CardTitle>
                Local {mode === "encrypt" ? "Encrypt" : "Decrypt"} (.age)
              </CardTitle>
              <Badge variant="success">Offline Ready</Badge>
            </div>
            <CardDescription>
              Files never leave your device. Standard <span className="font-mono text-fg">.age</span> output unlocks in any browser or the official CLI.
            </CardDescription>
          </div>

          <div className="inline-flex rounded-lg border border-border bg-bg p-0.5">
            <button
              type="button"
              onClick={() => setMode("encrypt")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition",
                mode === "encrypt"
                  ? "bg-primary text-primary-fg shadow-sm"
                  : "text-muted hover:text-fg"
              )}
            >
              <Lock className="h-3.5 w-3.5" />
              Encrypt
            </button>
            <button
              type="button"
              onClick={() => setMode("decrypt")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition",
                mode === "decrypt"
                  ? "bg-primary text-primary-fg shadow-sm"
                  : "text-muted hover:text-fg"
              )}
            >
              <Unlock className="h-3.5 w-3.5" />
              Decrypt
            </button>
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          <Dropzone
            title={
              mode === "encrypt"
                ? "Drop files or an entire folder to encrypt"
                : "Drop one or more .age files to decrypt"
            }
            subtitle="Processed strictly in browser memory with zero server upload."
            items={items}
            onChange={setItems}
            allowFolders={mode === "encrypt"}
          />

          {progress ? <ProgressBar label={progress.label} percent={progress.percent} /> : null}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              size="lg"
              disabled={busy || items.length === 0}
              onClick={handleRun}
            >
              {mode === "encrypt" ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
              {busy
                ? "Working locally..."
                : mode === "encrypt"
                  ? "Encrypt Locally"
                  : "Decrypt Locally"}
            </Button>
            <span className="font-mono text-[11px] text-muted">
              0 bytes sent over network
            </span>
          </div>

          {status ? (
            <div
              className={cn(
                "space-y-1 rounded-xl border p-4 text-xs",
                status.type === "ok"
                  ? "border-emerald-500/30 bg-emerald-500/10 text-fg"
                  : "border-red-500/30 bg-red-500/10 text-red-500"
              )}
            >
              {status.lines.map((line, i) => (
                <p key={i} className="break-all font-mono">
                  {line}
                </p>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Right Column Bento Tiles: Credentials & Options */}
      <div className="space-y-4 lg:col-span-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Key Method</CardTitle>
            <CardDescription>Choose passphrase 2FA or Post-Quantum public key.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 rounded-lg border border-border bg-bg p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setAuthMethod("passphrase")}
                className={cn(
                  "rounded-md py-1.5 font-medium transition",
                  authMethod === "passphrase"
                    ? "bg-surface-2 text-fg shadow-sm"
                    : "text-muted hover:text-fg"
                )}
              >
                Password / 2FA
              </button>
              <button
                type="button"
                onClick={() => setAuthMethod("pq-keypair")}
                className={cn(
                  "inline-flex items-center justify-center gap-1 rounded-md py-1.5 font-medium transition",
                  authMethod === "pq-keypair"
                    ? "bg-surface-2 text-fg shadow-sm"
                    : "text-muted hover:text-fg"
                )}
              >
                <Shield className="h-3 w-3 text-emerald-500" />
                PQ Key
              </button>
            </div>

            {authMethod === "passphrase" ? (
              <div className="space-y-4">
                <PasswordInput
                  id="local-password"
                  label="Password (optional with keyfile)"
                  value={password}
                  onChange={setPassword}
                  showGenerator={mode === "encrypt"}
                  showStrength={mode === "encrypt"}
                />
                <Separator />
                <div className="space-y-2">
                  <Label htmlFor="local-keyfile">Optional Keyfile (2FA)</Label>
                  <Input
                    id="local-keyfile"
                    type="file"
                    onChange={(e) => setKeyfile(e.target.files?.[0] ?? null)}
                    className="h-auto py-1.5 text-xs file:mr-2 file:rounded-md file:border-0 file:bg-surface-2 file:px-2 file:py-1 file:text-xs file:font-medium file:text-fg"
                  />
                  {mode === "encrypt" ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full"
                      onClick={handleGenerateKeyfile}
                    >
                      <Key className="h-3.5 w-3.5" />
                      Generate 256-bit .key File
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : mode === "encrypt" ? (
              <div className="space-y-3">
                <Label htmlFor="pq-recipient">Recipient Public Key (age1pq1...)</Label>
                <Input
                  id="pq-recipient"
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                  placeholder="age1pq1..."
                  className="font-mono text-xs"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  onClick={handleGeneratePqKeypair}
                  disabled={busy}
                >
                  <Shield className="h-3.5 w-3.5 text-emerald-500" />
                  Generate PQ Keypair
                </Button>
                {generatedKeys ? (
                  <div className="space-y-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs">
                    <p className="inline-flex items-center gap-1.5 font-medium text-emerald-500">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      ML-KEM-768 + X25519 ready
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full"
                      onClick={() =>
                        triggerDownload(
                          `${generatedKeys.identity}\n`,
                          `age-pq-identity-${Date.now()}.txt`,
                          "text/plain"
                        )
                      }
                    >
                      <Download className="h-3.5 w-3.5" />
                      Backup Private Key
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="pq-identity">Private Identity Key</Label>
                <Textarea
                  id="pq-identity"
                  value={identity}
                  onChange={(e) => setIdentity(e.target.value)}
                  placeholder="AGE-SECRET-KEY-PQ-1..."
                  className="font-mono text-xs"
                />
              </div>
            )}
          </CardContent>
        </Card>

        {mode === "encrypt" ? (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Pre-Processing</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <label className="flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={stripExif}
                  onChange={(e) => setStripExif(e.target.checked)}
                  className="mt-0.5 rounded border-border accent-emerald-500"
                />
                <span>
                  <span className="font-medium text-fg">Strip image EXIF / GPS</span>
                  <span className="block text-muted">Removes camera &amp; location tags before encrypting.</span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={bundleAsZip}
                  onChange={(e) => setBundleAsZip(e.target.checked)}
                  className="mt-0.5 rounded border-border accent-emerald-500"
                />
                <span>
                  <span className="font-medium text-fg">Bundle as single ZIP</span>
                  <span className="block text-muted">Packs multiple files into one <span className="font-mono">.zip.age</span>.</span>
                </span>
              </label>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
