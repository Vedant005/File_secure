import { useState } from "react";
import { Check, Copy, QrCode, RefreshCw, Trash2 } from "lucide-react";
import { QRCodeModal } from "../components/QRCodeModal";
import { deleteDrop, fetchDropJobs, type DropJobInfo } from "../lib/api";
import { formatBytes, formatTimeRemaining } from "../lib/format";
import {
  loadSavedDrops,
  removeSavedDrop,
  type SavedDrop,
} from "../lib/storage/myDrops";

export default function MyDropsPage() {
  const [drops, setDrops] = useState<SavedDrop[]>(() => loadSavedDrops());
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [jobInfo, setJobInfo] = useState<Record<string, { dropStatus: string; jobs: DropJobInfo[] }>>(
    {}
  );
  const [statusError, setStatusError] = useState<string | null>(null);

  const handleCopy = async (drop: SavedDrop) => {
    await navigator.clipboard?.writeText(drop.shareUrl).catch(() => undefined);
    setCopiedToken(drop.token);
    setTimeout(() => setCopiedToken(null), 1500);
  };

  const handleRefresh = async (token: string) => {
    setStatusError(null);
    try {
      const info = await fetchDropJobs(token);
      setJobInfo((prev) => ({
        ...prev,
        [token]: { dropStatus: info.dropStatus, jobs: info.jobs },
      }));
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : "Could not load status");
    }
  };

  const handleRevoke = async (drop: SavedDrop) => {
    setStatusError(null);
    try {
      await deleteDrop(drop.token, drop.deleteToken);
    } catch {
      // Remove locally even if already expired/deleted on server
    }
    setDrops(removeSavedDrop(drop.token));
  };

  return (
    <section className="card space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-fg">My Drops (Local Browser History)</h2>
        <p className="text-xs text-muted">
          Stored strictly in your browser&apos;s <span className="font-mono text-fg">localStorage</span> — no account needed. Clearing browser data removes this list.
        </p>
      </div>

      {statusError ? (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-400">
          {statusError}
        </div>
      ) : null}

      {drops.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-bg p-8 text-center text-sm text-muted">
          No drops created in this browser yet.
        </div>
      ) : (
        <div className="space-y-3">
          {drops.map((drop) => {
            const live = jobInfo[drop.token];
            return (
              <div
                key={drop.token}
                className="space-y-2.5 rounded-xl border border-border bg-bg p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-fg">{drop.label}</p>
                    <p className="font-mono text-[11px] text-muted">
                      {formatBytes(drop.sizeBytes)} · {drop.encryptionMode} ·{" "}
                      {formatTimeRemaining(drop.expiresAt)}
                      {live ? ` · server: ${live.dropStatus}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      className="btn-secondary px-2.5 py-1.5 text-xs"
                      onClick={() => handleRefresh(drop.token)}
                      title="Check server & background job status"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Status
                    </button>
                    <button
                      type="button"
                      className="btn-secondary px-2.5 py-1.5 text-xs"
                      onClick={() => handleCopy(drop)}
                    >
                      {copiedToken === drop.token ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      Copy
                    </button>
                    <button
                      type="button"
                      className="btn-secondary px-2.5 py-1.5 text-xs"
                      onClick={() => setQrUrl(drop.shareUrl)}
                    >
                      <QrCode className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      className="btn-danger px-2.5 py-1.5 text-xs"
                      onClick={() => handleRevoke(drop)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Revoke
                    </button>
                  </div>
                </div>

                {live && live.jobs.length > 0 ? (
                  <div className="flex flex-wrap gap-2 border-t border-border/60 pt-2">
                    {live.jobs.map((job) => (
                      <span
                        key={job.id}
                        className="rounded-full border border-border bg-surface px-2.5 py-0.5 font-mono text-[11px] text-muted"
                      >
                        {job.job_type}: <span className="text-fg">{job.status}</span>
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <QRCodeModal open={Boolean(qrUrl)} url={qrUrl ?? ""} onClose={() => setQrUrl(null)} />
    </section>
  );
}
