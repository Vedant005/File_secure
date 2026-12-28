import { useState } from "react";
import { Download, Eraser, Search, ShieldCheck } from "lucide-react";
import { Dropzone } from "../components/Dropzone";
import type { FileWithPath } from "../lib/crypto/bundle";
import {
  inspectMetadataBytes,
  scrubMetadataBytes,
  type InspectResult,
  type ScrubResult,
} from "../lib/crypto/metadata";
import { formatBytes, triggerDownload } from "../lib/format";

export default function ToolsPage() {
  const [items, setItems] = useState<FileWithPath[]>([]);
  const [inspectResult, setInspectResult] = useState<InspectResult | null>(null);
  const [scrubResult, setScrubResult] = useState<ScrubResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSelect = async (next: FileWithPath[]) => {
    setItems(next);
    setScrubResult(null);
    setInspectResult(null);
    setError(null);
    if (next.length === 0) return;

    setBusy(true);
    try {
      const f = next[0].file;
      const bytes = new Uint8Array(await f.arrayBuffer());
      const result = await inspectMetadataBytes(bytes, f.name, f.type);
      setInspectResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not inspect file metadata");
    } finally {
      setBusy(false);
    }
  };

  const handleScrub = async () => {
    if (items.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const f = items[0].file;
      const bytes = new Uint8Array(await f.arrayBuffer());
      const result = await scrubMetadataBytes(bytes, f.name, f.type, f);
      setScrubResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to scrub metadata");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <Eraser className="h-5 w-5 text-accent" />
          <h2 className="text-lg font-semibold text-fg">Deep Metadata Inspector &amp; Scrubber</h2>
        </div>
        <p className="text-xs text-muted">
          Inspect and strip hidden GPS coordinates, camera info, author names, company tags, and XMP streams from{" "}
          <span className="font-mono text-fg">JPEG / PNG / WebP / PDF / DOCX / XLSX / PPTX</span> — 100% offline in your browser.
        </p>
      </div>

      <Dropzone
        multiple={false}
        allowFolders={false}
        title="Drop an image, PDF, or Office document to inspect"
        subtitle="Zero bytes leave your device."
        items={items}
        onChange={(next) => void handleSelect(next)}
      />

      {error ? (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3.5 text-xs text-red-400">
          {error}
        </div>
      ) : null}

      {inspectResult ? (
        <div className="space-y-4 rounded-xl border border-border bg-bg p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
              <Search className="h-4 w-4 text-accent" />
              Detected Metadata ({inspectResult.fields.length} items · {inspectResult.kind})
            </span>
            {inspectResult.kind !== "unsupported" ? (
              <button
                type="button"
                className="btn-primary py-1.5 text-xs"
                disabled={busy}
                onClick={() => void handleScrub()}
              >
                <Eraser className="h-3.5 w-3.5" />
                {busy ? "Scrubbing..." : "Scrub Metadata"}
              </button>
            ) : null}
          </div>

          <p className="text-xs text-muted">{inspectResult.cleanNote}</p>

          {inspectResult.fields.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-xs">
                <thead className="border-b border-border text-[11px] text-muted">
                  <tr>
                    <th className="py-1.5 pr-4">Field</th>
                    <th className="py-1.5">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {inspectResult.fields.map((f, i) => (
                    <tr key={`${f.key}-${i}`} className="border-b border-border/40">
                      <td className="py-1.5 pr-4 text-muted">{f.key}</td>
                      <td className="break-all py-1.5 text-fg">{f.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : inspectResult.kind !== "unsupported" ? (
            <p className="text-xs text-emerald-500">
              No identifying metadata segments detected in this file.
            </p>
          ) : null}
        </div>
      ) : null}

      {scrubResult ? (
        <div className="space-y-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-500">
              <ShieldCheck className="h-4 w-4" />
              Scrubbed! Before: {scrubResult.beforeFields.length} fields → After:{" "}
              {scrubResult.afterFields.length} fields ({formatBytes(scrubResult.cleanBytes.byteLength)})
            </span>
            <button
              type="button"
              className="btn-primary py-1.5 text-xs"
              onClick={() =>
                triggerDownload(
                  scrubResult.cleanBytes,
                  scrubResult.cleanFilename,
                  scrubResult.mime
                )
              }
            >
              <Download className="h-3.5 w-3.5" />
              Download Clean File
            </button>
          </div>
          {scrubResult.afterFields.length > 0 ? (
            <p className="text-[11px] text-amber-500">
              Remaining non-identifying fields: {scrubResult.afterFields.map((f) => f.key).join(", ")}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
