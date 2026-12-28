import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Check,
  Copy,
  Download,
  QrCode,
  Radio,
  Send,
  ShieldCheck,
  Wifi,
} from "lucide-react";
import { Dropzone } from "../components/Dropzone";
import { ProgressBar } from "../components/ProgressBar";
import { QRCodeModal } from "../components/QRCodeModal";
import type { FileWithPath } from "../lib/crypto/bundle";
import { formatBytes, triggerDownload } from "../lib/format";
import {
  P2PTransferSession,
  type P2PState,
  type ReceivedP2PFile,
} from "../lib/webrtc/p2pClient";

export default function P2PPage() {
  const [role, setRole] = useState<"sender" | "receiver">(() =>
    window.location.hash.replace(/^#/, "").length === 6 ? "receiver" : "sender"
  );
  const [joinCode, setJoinCode] = useState(() =>
    window.location.hash.replace(/^#/, "").toUpperCase().slice(0, 6)
  );
  const [roomCode, setRoomCode] = useState("");
  const [safetyCode, setSafetyCode] = useState("");
  const [state, setState] = useState<P2PState>("idle");
  const [detail, setDetail] = useState("");
  const [progress, setProgress] = useState<{ label: string; percent: number } | null>(null);
  const [items, setItems] = useState<FileWithPath[]>([]);
  const [received, setReceived] = useState<ReceivedP2PFile[]>([]);
  const [copied, setCopied] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  const sessionRef = useRef<P2PTransferSession | null>(null);

  useEffect(() => {
    return () => {
      sessionRef.current?.close();
    };
  }, []);

  const connect = async () => {
    sessionRef.current?.close();
    setRoomCode("");
    setSafetyCode("");
    setProgress(null);

    const session = new P2PTransferSession(role, {
      onState: (next, msg) => {
        setState(next);
        setDetail(msg ?? "");
      },
      onRoomCode: (code) => setRoomCode(code),
      onSafetyCode: (digits) => setSafetyCode(digits),
      onProgress: (label, percent) => setProgress({ label, percent }),
      onFileReceived: (file) => setReceived((prev) => [file, ...prev]),
    });

    sessionRef.current = session;
    try {
      await session.start(role === "receiver" ? joinCode : undefined);
    } catch (err) {
      setState("error");
      setDetail(err instanceof Error ? err.message : "Could not start P2P session");
    }
  };

  const disconnect = () => {
    sessionRef.current?.close();
    sessionRef.current = null;
    setState("idle");
    setDetail("Disconnected.");
    setRoomCode("");
    setSafetyCode("");
    setProgress(null);
  };

  const handleSendFiles = async () => {
    if (!sessionRef.current || items.length === 0) return;
    try {
      for (const item of items) {
        await sessionRef.current.sendFile(item.file);
      }
    } catch (err) {
      setState("error");
      setDetail(err instanceof Error ? err.message : "Transfer failed");
    }
  };

  const shareUrl = roomCode ? `${window.location.origin}/p2p#${roomCode}` : "";

  const copyCode = async (val: string) => {
    await navigator.clipboard?.writeText(val).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const isConnected = state === "connected" || state === "transferring" || state === "done";

  return (
    <section className="card space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Radio className="h-5 w-5 text-accent" />
            <h2 className="text-lg font-semibold text-fg">Direct P2P Transfer (WebRTC)</h2>
          </div>
          <p className="text-xs text-muted">
            Stream files straight from browser to browser with DTLS encryption — zero cloud storage, zero size cap. Both tabs must stay open during transfer.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-border bg-bg p-1 text-xs">
          <button
            type="button"
            disabled={state !== "idle" && state !== "error"}
            onClick={() => setRole("sender")}
            className={`rounded-lg px-3 py-1.5 font-semibold transition ${
              role === "sender" ? "bg-accent text-white" : "text-muted hover:text-fg"
            }`}
          >
            Send
          </button>
          <button
            type="button"
            disabled={state !== "idle" && state !== "error"}
            onClick={() => setRole("receiver")}
            className={`rounded-lg px-3 py-1.5 font-semibold transition ${
              role === "receiver" ? "bg-accent text-white" : "text-muted hover:text-fg"
            }`}
          >
            Receive
          </button>
        </div>
      </div>

      {role === "receiver" && (state === "idle" || state === "error") ? (
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            maxLength={6}
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            placeholder="6-CHAR CODE"
            className="input max-w-[200px] text-center font-mono text-base font-bold tracking-[0.25em] uppercase"
          />
          <button
            type="button"
            className="btn-primary"
            disabled={joinCode.trim().length !== 6}
            onClick={() => void connect()}
          >
            <Wifi className="h-4 w-4" />
            Connect to Peer
          </button>
        </div>
      ) : null}

      {role === "sender" && (state === "idle" || state === "error") ? (
        <button type="button" className="btn-primary" onClick={() => void connect()}>
          <Wifi className="h-4 w-4" />
          Create 6-Character Pairing Code
        </button>
      ) : null}

      {roomCode ? (
        <div className="space-y-3 rounded-xl border border-accent/40 bg-accent/10 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted">
                Pairing Code
              </p>
              <p className="font-mono text-2xl font-bold tracking-[0.3em] text-fg">{roomCode}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-secondary py-1.5 text-xs"
                onClick={() => void copyCode(roomCode)}
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                Copy Code
              </button>
              <button
                type="button"
                className="btn-secondary py-1.5 text-xs"
                onClick={() => setQrOpen(true)}
              >
                <QrCode className="h-3.5 w-3.5" />
                QR Link
              </button>
              <button type="button" className="btn-danger py-1.5 text-xs" onClick={disconnect}>
                Disconnect
              </button>
            </div>
          </div>

          {safetyCode ? (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-500">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>
                DTLS Safety Digits: <strong className="font-mono tracking-widest">{safetyCode}</strong>{" "}
                — verify both devices show the same numbers.
              </span>
            </div>
          ) : null}
        </div>
      ) : null}

      {detail ? (
        <p
          className={`rounded-xl border px-3.5 py-2.5 text-xs ${
            state === "error"
              ? "border-red-500/40 bg-red-500/10 text-red-400"
              : "border-border bg-bg text-muted"
          }`}
        >
          {detail}
        </p>
      ) : null}

      {role === "sender" && isConnected ? (
        <div className="space-y-4">
          <Dropzone
            allowFolders={false}
            title="Drop files to stream directly to peer"
            subtitle="Encrypted in transit with WebRTC DTLS + SHA-256 integrity check."
            items={items}
            onChange={setItems}
          />
          <button
            type="button"
            className="btn-primary"
            disabled={items.length === 0 || state === "transferring"}
            onClick={() => void handleSendFiles()}
          >
            <Send className="h-4 w-4" />
            Send {items.length} {items.length === 1 ? "File" : "Files"} Directly
          </button>
        </div>
      ) : null}

      {progress ? <ProgressBar label={progress.label} percent={progress.percent} /> : null}

      {received.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-fg">Received Files</h3>
          <ul className="space-y-2">
            {received.map((f, idx) => (
              <li
                key={`${f.name}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-bg px-4 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-mono font-semibold text-fg">{f.name}</p>
                  <p className="font-mono text-[11px] text-muted">
                    {formatBytes(f.size)} ·{" "}
                    <span className={f.verified ? "text-emerald-500" : "text-red-400"}>
                      {f.verified ? "SHA-256 verified" : "Checksum mismatch"}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-primary py-1.5 text-xs"
                  onClick={() => triggerDownload(f.bytes, f.name, f.mime)}
                >
                  <Download className="h-3.5 w-3.5" />
                  Save
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="border-t border-border pt-4 text-xs text-muted">
        Recipient offline or blocked by strict firewall/NAT?{" "}
        <Link to="/share" className="font-medium text-accent hover:underline">
          Switch to an encrypted Share Drop →
        </Link>
      </div>

      <QRCodeModal open={qrOpen} url={shareUrl} title="Scan to join P2P transfer room" onClose={() => setQrOpen(false)} />
    </section>
  );
}
