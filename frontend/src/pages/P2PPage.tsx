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
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../components/ui/card";
import { Input } from "../components/ui/input";
import type { FileWithPath } from "../lib/crypto/bundle";
import { formatBytes, triggerDownload } from "../lib/format";
import { cn } from "../lib/utils";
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
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <Card className="lg:col-span-8">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Radio className="h-4 w-4 text-sky-500" />
              <CardTitle>Direct P2P Transfer</CardTitle>
              <Badge variant="info">WebRTC DTLS</Badge>
            </div>
            <CardDescription>
              Stream straight browser-to-browser with zero server storage and no file size limit.
            </CardDescription>
          </div>

          <div className="inline-flex rounded-lg border border-border bg-bg p-0.5 text-xs">
            <button
              type="button"
              disabled={state !== "idle" && state !== "error"}
              onClick={() => setRole("sender")}
              className={cn(
                "rounded-md px-3 py-1.5 font-medium transition",
                role === "sender" ? "bg-primary text-primary-fg shadow-sm" : "text-muted hover:text-fg"
              )}
            >
              Send
            </button>
            <button
              type="button"
              disabled={state !== "idle" && state !== "error"}
              onClick={() => setRole("receiver")}
              className={cn(
                "rounded-md px-3 py-1.5 font-medium transition",
                role === "receiver" ? "bg-primary text-primary-fg shadow-sm" : "text-muted hover:text-fg"
              )}
            >
              Receive
            </button>
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          {role === "receiver" && (state === "idle" || state === "error") ? (
            <div className="flex flex-wrap gap-2">
              <Input
                type="text"
                maxLength={6}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="6-CHAR CODE"
                className="h-10 max-w-[200px] text-center font-mono text-base font-bold uppercase tracking-[0.25em]"
              />
              <Button
                size="lg"
                disabled={joinCode.trim().length !== 6}
                onClick={() => void connect()}
              >
                <Wifi className="h-4 w-4" />
                Connect to Peer
              </Button>
            </div>
          ) : null}

          {role === "sender" && (state === "idle" || state === "error") ? (
            <Button size="lg" onClick={() => void connect()}>
              <Wifi className="h-4 w-4" />
              Create 6-Character Pairing Code
            </Button>
          ) : null}

          {detail ? (
            <p
              className={cn(
                "rounded-xl border px-3.5 py-2.5 text-xs",
                state === "error"
                  ? "border-red-500/30 bg-red-500/10 text-red-500"
                  : "border-border bg-bg text-muted"
              )}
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
              <Button
                size="lg"
                disabled={items.length === 0 || state === "transferring"}
                onClick={() => void handleSendFiles()}
              >
                <Send className="h-4 w-4" />
                Send {items.length} {items.length === 1 ? "File" : "Files"} Directly
              </Button>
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
                        <span className={f.verified ? "text-emerald-500" : "text-red-500"}>
                          {f.verified ? "SHA-256 verified" : "Checksum mismatch"}
                        </span>
                      </p>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => triggerDownload(f.bytes, f.name, f.mime)}
                    >
                      <Download className="h-3.5 w-3.5" />
                      Save
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <div className="space-y-4 lg:col-span-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Pairing Session</CardTitle>
            <CardDescription>Share this code or scan the QR from the receiving device.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {roomCode ? (
              <>
                <div className="rounded-xl border border-border bg-bg p-4 text-center">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                    Room Code
                  </p>
                  <p className="mt-1 font-mono text-3xl font-bold tracking-[0.25em] text-fg">
                    {roomCode}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="secondary" size="sm" onClick={() => void copyCode(roomCode)}>
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                    Copy
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setQrOpen(true)}>
                    <QrCode className="h-3.5 w-3.5" />
                    QR
                  </Button>
                </div>
                <Button variant="destructive" size="sm" className="w-full" onClick={disconnect}>
                  Disconnect
                </Button>
              </>
            ) : (
              <p className="rounded-xl border border-dashed border-border bg-bg p-4 text-center text-xs text-muted">
                No active pairing session yet.
              </p>
            )}

            {safetyCode ? (
              <div className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-500">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  DTLS Safety Digits:{" "}
                  <strong className="font-mono tracking-widest">{safetyCode}</strong>
                </span>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Fallback Option</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs text-muted">
            <p>Recipient offline or blocked by a strict NAT/firewall?</p>
            <Link to="/share" className="block">
              <Button variant="outline" size="sm" className="w-full">
                Switch to Share Drop →
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>

      <QRCodeModal
        open={qrOpen}
        url={shareUrl}
        title="Scan to join P2P transfer room"
        onClose={() => setQrOpen(false)}
      />
    </div>
  );
}
