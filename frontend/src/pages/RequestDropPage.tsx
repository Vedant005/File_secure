import { useState } from "react";
import { Check, Copy, Download, Inbox, QrCode, RefreshCw, Shield, Trash2 } from "lucide-react";
import { QRCodeModal } from "../components/QRCodeModal";
import {
  closeFileRequest,
  createFileRequest,
  downloadDropCiphertext,
  fetchRequestSubmissions,
  type RequestSubmission,
} from "../lib/api";
import { decryptWithAge, generateAgeKeypair } from "../lib/crypto/age";
import { formatBytes, formatTimeRemaining, triggerDownload } from "../lib/format";
import {
  loadSavedRequests,
  removeSavedRequest,
  saveRequest,
  type SavedRequest,
} from "../lib/storage/myRequests";

export default function RequestDropPage() {
  const [label, setLabel] = useState("");
  const [maxSubmissions, setMaxSubmissions] = useState("10");
  const [ttlMinutes, setTtlMinutes] = useState("1440");
  const [usePqKey, setUsePqKey] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requests, setRequests] = useState<SavedRequest[]>(() => loadSavedRequests());
  const [submissions, setSubmissions] = useState<Record<string, RequestSubmission[]>>({});
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleCreate = async () => {
    if (!label.trim()) {
      setError("Enter a label for the file request.");
      return;
    }
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      let kp: { identity: string; recipient: string } | null = null;
      if (usePqKey) {
        kp = await generateAgeKeypair();
      }
      const created = await createFileRequest({
        label: label.trim(),
        recipientPublicKey: kp?.recipient,
        maxSubmissions: Number(maxSubmissions) || 10,
        ttlMinutes: Number(ttlMinutes) || 1440,
      });

      const requestUrl = `${window.location.origin}${created.requestPath}`;
      const next = saveRequest({
        token: created.token,
        adminToken: created.adminToken,
        requestUrl,
        label: created.label,
        recipientPublicKey: created.recipientPublicKey,
        identityPrivateKey: kp?.identity ?? null,
        maxSubmissions: created.maxSubmissions,
        expiresAt: created.expiresAt,
        createdAt: new Date().toISOString(),
      });
      setRequests(next);
      setLabel("");
      setStatusMsg(
        kp
          ? "Created PQ-encrypted dropbox! Private key saved in this browser — download a backup too."
          : "Created file request link."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create request");
    } finally {
      setBusy(false);
    }
  };

  const handleLoadSubmissions = async (reqItem: SavedRequest) => {
    setError(null);
    try {
      const res = await fetchRequestSubmissions(reqItem.token, reqItem.adminToken);
      setSubmissions((prev) => ({ ...prev, [reqItem.token]: res.submissions }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load submissions");
    }
  };

  const handleDownloadSubmission = async (
    reqItem: SavedRequest,
    sub: RequestSubmission
  ) => {
    setError(null);
    try {
      const { bytes } = await downloadDropCiphertext(sub.token, {});
      if (sub.encryption_mode === "age" && reqItem.identityPrivateKey) {
        const plain = await decryptWithAge(bytes, {
          identity: reqItem.identityPrivateKey,
        });
        const outName = sub.original_filename.replace(/\.age$/i, "") || `submission-${sub.token}`;
        triggerDownload(plain, outName);
      } else {
        triggerDownload(bytes, sub.original_filename || `submission-${sub.token}.age`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Download or decrypt failed");
    }
  };

  const handleClose = async (reqItem: SavedRequest) => {
    setError(null);
    try {
      await closeFileRequest(reqItem.token, reqItem.adminToken);
    } catch {
      // Remove locally even if already expired
    }
    setRequests(removeSavedRequest(reqItem.token));
  };

  const handleCopy = async (reqItem: SavedRequest) => {
    await navigator.clipboard?.writeText(reqItem.requestUrl).catch(() => undefined);
    setCopiedToken(reqItem.token);
    setTimeout(() => setCopiedToken(null), 1500);
  };

  return (
    <section className="space-y-6">
      <div className="card space-y-5">
        <div>
          <h2 className="text-lg font-semibold text-fg">Request a File (Reverse Share Dropbox)</h2>
          <p className="text-xs text-muted">
            Create a link where anyone can send you encrypted files without signing up. With hybrid Post-Quantum{" "}
            <span className="font-mono text-fg">age1pq1...</span> enabled, senders lock files directly to your public key.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div className="md:col-span-1">
            <label htmlFor="req-label" className="mb-1.5 block text-xs font-medium text-muted">
              Dropbox Title
            </label>
            <input
              id="req-label"
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Tax Documents 2026"
              className="input"
            />
          </div>
          <div>
            <label htmlFor="req-max" className="mb-1.5 block text-xs font-medium text-muted">
              Max Submissions
            </label>
            <input
              id="req-max"
              type="number"
              min={1}
              max={100}
              value={maxSubmissions}
              onChange={(e) => setMaxSubmissions(e.target.value)}
              className="input"
            />
          </div>
          <div>
            <label htmlFor="req-ttl" className="mb-1.5 block text-xs font-medium text-muted">
              Expires After
            </label>
            <select
              id="req-ttl"
              value={ttlMinutes}
              onChange={(e) => setTtlMinutes(e.target.value)}
              className="input"
            >
              <option value="60">1 Hour</option>
              <option value="1440">24 Hours</option>
              <option value="4320">3 Days</option>
              <option value="10080">7 Days</option>
            </select>
          </div>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-fg">
          <input
            type="checkbox"
            checked={usePqKey}
            onChange={(e) => setUsePqKey(e.target.checked)}
            className="rounded border-border accent-accent"
          />
          <Shield className="h-3.5 w-3.5 text-emerald-500" />
          Generate hybrid Post-Quantum keypair (<span className="font-mono">ML-KEM-768 + X25519</span>) so only I can decrypt uploads
        </label>

        <div>
          <button type="button" className="btn-primary" disabled={busy} onClick={handleCreate}>
            <Inbox className="h-4 w-4" />
            {busy ? "Creating Dropbox..." : "Create Encrypted Dropbox Link"}
          </button>
        </div>

        {error ? (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-400">
            {error}
          </div>
        ) : null}
        {statusMsg ? (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-500">
            {statusMsg}
          </div>
        ) : null}
      </div>

      <div className="card space-y-4">
        <h3 className="text-sm font-semibold text-fg">Your Active File Requests (Local History)</h3>
        {requests.length === 0 ? (
          <p className="text-xs text-muted">No file requests created in this browser yet.</p>
        ) : (
          <div className="space-y-3">
            {requests.map((item) => {
              const subs = submissions[item.token];
              return (
                <div key={item.token} className="space-y-3 rounded-xl border border-border bg-bg p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-fg">{item.label}</p>
                      <p className="font-mono text-[11px] text-muted">
                        {item.recipientPublicKey ? "PQ public-key encrypted" : "Open upload"} ·{" "}
                        {formatTimeRemaining(item.expiresAt)}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        className="btn-secondary px-2.5 py-1.5 text-xs"
                        onClick={() => handleLoadSubmissions(item)}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Submissions
                      </button>
                      <button
                        type="button"
                        className="btn-secondary px-2.5 py-1.5 text-xs"
                        onClick={() => handleCopy(item)}
                      >
                        {copiedToken === item.token ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        Copy Link
                      </button>
                      <button
                        type="button"
                        className="btn-secondary px-2.5 py-1.5 text-xs"
                        onClick={() => setQrUrl(item.requestUrl)}
                      >
                        <QrCode className="h-3.5 w-3.5" />
                      </button>
                      {item.identityPrivateKey ? (
                        <button
                          type="button"
                          className="btn-secondary px-2.5 py-1.5 text-xs"
                          onClick={() =>
                            triggerDownload(
                              `${item.identityPrivateKey}\n`,
                              `request-${item.token}-pq-key.txt`,
                              "text/plain"
                            )
                          }
                          title="Backup private key"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="btn-danger px-2.5 py-1.5 text-xs"
                        onClick={() => handleClose(item)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Close
                      </button>
                    </div>
                  </div>

                  {subs ? (
                    subs.length === 0 ? (
                      <p className="border-t border-border/60 pt-2 text-xs text-muted">
                        No submissions received yet.
                      </p>
                    ) : (
                      <ul className="space-y-1.5 border-t border-border/60 pt-3">
                        {subs.map((sub) => (
                          <li
                            key={sub.token}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs"
                          >
                            <span className="font-mono text-fg">
                              {sub.token} · {formatBytes(sub.size_bytes)} · {sub.status}
                            </span>
                            {sub.status === "active" ? (
                              <button
                                type="button"
                                className="btn-secondary px-2.5 py-1 text-[11px]"
                                onClick={() => handleDownloadSubmission(item, sub)}
                              >
                                <Download className="h-3 w-3" />
                                {item.identityPrivateKey ? "Download & Decrypt" : "Download"}
                              </button>
                            ) : (
                              <span className="text-[11px] text-muted">{sub.status}</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <QRCodeModal open={Boolean(qrUrl)} url={qrUrl ?? ""} onClose={() => setQrUrl(null)} />
    </section>
  );
}
