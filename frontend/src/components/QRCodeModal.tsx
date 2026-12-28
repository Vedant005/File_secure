import { useRef } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Download, X } from "lucide-react";

interface QRCodeModalProps {
  open: boolean;
  url: string;
  title?: string;
  onClose: () => void;
}

export function QRCodeModal({
  open,
  url,
  title = "Scan to open secure share link",
  onClose,
}: QRCodeModalProps) {
  const wrapRef = useRef<HTMLDivElement>(null);

  if (!open) return null;

  const downloadSvg = () => {
    const svg = wrapRef.current?.querySelector("svg");
    if (!svg) return;
    const serialized = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([serialized], { type: "image/svg+xml" });
    const dlUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = dlUrl;
    a.download = "file-secure-qr.svg";
    a.click();
    setTimeout(() => URL.revokeObjectURL(dlUrl), 1000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="card w-full max-w-sm space-y-4 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-fg">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-muted hover:bg-surface-2 hover:text-fg"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div
          ref={wrapRef}
          className="mx-auto inline-flex rounded-2xl bg-white p-4 shadow-inner"
        >
          <QRCodeSVG value={url} size={200} level="M" />
        </div>
        <p className="break-all rounded-lg border border-border bg-bg p-2 font-mono text-[11px] text-muted">
          {url}
        </p>
        <p className="text-[11px] text-muted">
          Note: The key after <span className="font-mono text-fg">#</span> stays local and is never sent to the server.
        </p>
        <button type="button" className="btn-secondary w-full" onClick={downloadSvg}>
          <Download className="h-4 w-4" />
          Download QR (SVG)
        </button>
      </div>
    </div>
  );
}
