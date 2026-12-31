import { useState } from "react";
import { Check, Copy, QrCode, Share2, Shield, Trash2 } from "lucide-react";
import { Dropzone } from "../components/Dropzone";
import { PasswordInput } from "../components/PasswordInput";
import { ProgressBar } from "../components/ProgressBar";
import { QRCodeModal } from "../components/QRCodeModal";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../components/ui/card";
import { Input, Label, Textarea } from "../components/ui/input";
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
import { cn } from "../lib/utils";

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
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Main Upload Tile */}
      <Card className="lg:col-span-8">
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>Zero-Knowledge Share Drop</CardTitle>
            <Badge variant="success">
              <Shield className="h-3 w-3" />
              Hidden Metadata
            </Badge>
          </div>
          <CardDescription>
            Filenames, notes, and 1 MB chunks are locked in your browser before upload. Only scrambled ciphertext reaches the server.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          <Dropzone
            title="Drop files or a folder to encrypt & share"
            subtitle="Multiple files are automatically bundled into an encrypted ZIP."
            items={items}
            onChange={setItems}
          />

          <div className="space-y-1.5">
            <Label htmlFor="share-note">Optional Encrypted Sender Note</Label>
            <Textarea
              id="share-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Message only the recipient will see after unlocking..."
              className="min-h-[76px]"
            />
          </div>

          {progress ? <ProgressBar label={progress.label} percent={progress.percent} /> : null}

          <Button
            size="lg"
            disabled={busy || items.length === 0}
            onClick={handleCreateDrop}
          >
            <Share2 className="h-4 w-4" />
            {busy ? "Encrypting & Uploading..." : "Encrypt & Create Share Link"}
          </Button>

          {error ? (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-500">
              {error}
            </div>
          ) : null}

          {created ? (
            <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-emerald-500">
                  Share Link Ready
                </p>
                <span className="font-mono text-xs text-muted">
                  {formatBytes(created.sizeBytes)} · Expires{" "}
                  {new Date(created.expiresAt).toLocaleString()}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Input
                  type="text"
                  readOnly
                  value={created.shareUrl}
                  className="flex-1 font-mono text-xs"
                />
                <Button variant="secondary" size="sm" onClick={handleCopy}>
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copied ? "Copied" : "Copy"}
                </Button>
                <Button variant="outline" size="sm" onClick={() => setQrOpen(true)}>
                  <QrCode className="h-3.5 w-3.5" />
                  QR
                </Button>
                <Button variant="destructive" size="sm" onClick={handleDelete}>
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </Button>
              </div>
              {created.mode === "password" ? (
                <p className="text-xs text-amber-500">
                  Send your decryption password through a separate channel!
                </p>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Right Column: Key Mode & Ephemeral Policy */}
      <div className="space-y-4 lg:col-span-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Key Delivery Mode</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            <button
              type="button"
              onClick={() => setShareMode("url-fragment")}
              className={cn(
                "w-full rounded-xl border p-3 text-left transition",
                shareMode === "url-fragment"
                  ? "border-emerald-500/60 bg-emerald-500/10"
                  : "border-border bg-bg hover:border-fg/25"
              )}
            >
              <p className="text-xs font-semibold text-fg">Link with #key (Default)</p>
              <p className="mt-1 text-[11px] text-muted">
                One-click link. Fragment never leaves the browser.
              </p>
            </button>
            <button
              type="button"
              onClick={() => setShareMode("password")}
              className={cn(
                "w-full rounded-xl border p-3 text-left transition",
                shareMode === "password"
                  ? "border-emerald-500/60 bg-emerald-500/10"
                  : "border-border bg-bg hover:border-fg/25"
              )}
            >
              <p className="text-xs font-semibold text-fg">Password Mode (Argon2id)</p>
              <p className="mt-1 text-[11px] text-muted">
                No key in the URL. Share the password separately.
              </p>
            </button>
            {shareMode === "password" ? (
              <div className="pt-2">
                <PasswordInput
                  id="share-password"
                  label="Encryption Password"
                  value={sharePassword}
                  onChange={setSharePassword}
                />
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Self-Destruct Policy</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="share-ttl">Auto-Expire After</Label>
              <select
                id="share-ttl"
                value={ttlMinutes}
                onChange={(e) => setTtlMinutes(e.target.value)}
                className="input h-9 text-xs"
              >
                <option value="15">15 Minutes</option>
                <option value="60">1 Hour</option>
                <option value="1440">24 Hours</option>
                <option value="10080">7 Days</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="share-max">Max Downloads</Label>
              <select
                id="share-max"
                value={maxDownloads}
                onChange={(e) => setMaxDownloads(e.target.value)}
                className="input h-9 text-xs"
              >
                <option value="1">1 (Burn After Reading)</option>
                <option value="5">5 Downloads</option>
                <option value="25">25 Downloads</option>
                <option value="">Unlimited until expiry</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="share-passcode">Optional Server Passcode</Label>
              <Input
                id="share-passcode"
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Extra download gate"
                className="text-xs"
              />
            </div>
          </CardContent>
        </Card>
      </div>

      <QRCodeModal
        open={qrOpen}
        url={created?.shareUrl ?? ""}
        onClose={() => setQrOpen(false)}
      />
    </div>
  );
}
