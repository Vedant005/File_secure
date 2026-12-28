import { fetchP2PConfig } from "../api";
import { sha256Hex } from "../crypto/dropCrypto";

const CHUNK_BYTES = 64 * 1024; // 64 KiB safe WebRTC DataChannel chunk
const BUFFER_THRESHOLD = 512 * 1024;

export type P2PState =
  | "idle"
  | "connecting"
  | "waiting"
  | "handshaking"
  | "connected"
  | "transferring"
  | "done"
  | "error";

export interface ReceivedP2PFile {
  name: string;
  mime: string;
  size: number;
  sha256: string;
  verified: boolean;
  bytes: Uint8Array;
}

export interface P2PCallbacks {
  onState: (state: P2PState, detail?: string) => void;
  onRoomCode: (code: string) => void;
  onSafetyCode: (digits: string) => void;
  onProgress: (label: string, percent: number) => void;
  onFileReceived: (file: ReceivedP2PFile) => void;
}

function getWsUrl(signalingPath: string): string {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}${signalingPath}`;
}

async function computeSafetyDigits(sdpA: string, sdpB: string): Promise<string> {
  const fpA = sdpA.match(/a=fingerprint:sha-256\s+([^\r\n]+)/i)?.[1]?.trim() ?? "";
  const fpB = sdpB.match(/a=fingerprint:sha-256\s+([^\r\n]+)/i)?.[1]?.trim() ?? "";
  if (!fpA || !fpB) return "------";
  const ordered = [fpA, fpB].sort().join("|");
  const digest = await sha256Hex(new TextEncoder().encode(ordered));
  const num = parseInt(digest.slice(0, 8), 16) % 1_000_000;
  const str = String(num).padStart(6, "0");
  return `${str.slice(0, 3)} ${str.slice(3)}`;
}

export class P2PTransferSession {
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private role: "sender" | "receiver";
  private callbacks: P2PCallbacks;
  private localSdp = "";
  private remoteSdp = "";

  // Receive buffer state
  private incomingMeta: { name: string; mime: string; size: number; sha256: string } | null =
    null;
  private incomingChunks: Uint8Array[] = [];
  private incomingBytes = 0;

  constructor(role: "sender" | "receiver", callbacks: P2PCallbacks) {
    this.role = role;
    this.callbacks = callbacks;
  }

  private sendSignal(payload: unknown): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "signal", payload }));
    }
  }

  private async setupPeerConnection(iceServers: RTCIceServer[]): Promise<RTCPeerConnection> {
    const pc = new RTCPeerConnection({ iceServers });
    this.pc = pc;

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        this.sendSignal({ candidate: e.candidate.toJSON() });
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
        this.callbacks.onState(
          "error",
          "Direct P2P connection dropped (NAT/firewall may require Share Drop fallback)."
        );
      }
    };

    if (this.role === "sender") {
      const dc = pc.createDataChannel("file-secure-p2p", { ordered: true });
      dc.binaryType = "arraybuffer";
      this.wireDataChannel(dc);
    } else {
      pc.ondatachannel = (e) => {
        e.channel.binaryType = "arraybuffer";
        this.wireDataChannel(e.channel);
      };
    }

    return pc;
  }

  private wireDataChannel(dc: RTCDataChannel): void {
    this.dc = dc;

    dc.onopen = () => {
      this.callbacks.onState("connected", "Direct DTLS-encrypted P2P channel ready!");
    };

    dc.onclose = () => {
      if (this.pc?.connectionState === "closed") return;
      this.callbacks.onState("idle", "Peer disconnected.");
    };

    dc.onmessage = (event) => {
      if (typeof event.data === "string") {
        void this.handleControlMessage(event.data);
      } else if (event.data instanceof ArrayBuffer) {
        void this.handleBinaryChunk(new Uint8Array(event.data));
      }
    };
  }

  private async handleControlMessage(raw: string): Promise<void> {
    try {
      const msg = JSON.parse(raw) as
        | { kind: "file-start"; name: string; mime: string; size: number; sha256: string }
        | { kind: "file-end" };

      if (msg.kind === "file-start") {
        this.incomingMeta = {
          name: msg.name,
          mime: msg.mime,
          size: msg.size,
          sha256: msg.sha256,
        };
        this.incomingChunks = [];
        this.incomingBytes = 0;
        this.callbacks.onState("transferring", `Receiving ${msg.name}...`);
        this.callbacks.onProgress(`Receiving ${msg.name}`, 0);
      } else if (msg.kind === "file-end" && this.incomingMeta) {
        const merged = new Uint8Array(this.incomingBytes);
        let offset = 0;
        for (const chunk of this.incomingChunks) {
          merged.set(chunk, offset);
          offset += chunk.byteLength;
        }
        const computed = await sha256Hex(merged);
        this.callbacks.onFileReceived({
          name: this.incomingMeta.name,
          mime: this.incomingMeta.mime,
          size: merged.byteLength,
          sha256: computed,
          verified: computed === this.incomingMeta.sha256,
          bytes: merged,
        });
        this.callbacks.onProgress(`Received ${this.incomingMeta.name}`, 100);
        this.callbacks.onState("done", `Received ${this.incomingMeta.name} directly!`);
        this.incomingMeta = null;
        this.incomingChunks = [];
        this.incomingBytes = 0;
      }
    } catch {
      this.callbacks.onState("error", "Malformed P2P control frame.");
    }
  }

  private async handleBinaryChunk(chunk: Uint8Array): Promise<void> {
    if (!this.incomingMeta) return;
    this.incomingChunks.push(chunk);
    this.incomingBytes += chunk.byteLength;
    const pct =
      this.incomingMeta.size > 0
        ? Math.round((this.incomingBytes / this.incomingMeta.size) * 100)
        : 100;
    this.callbacks.onProgress(`Receiving ${this.incomingMeta.name}`, Math.min(99, pct));
  }

  async start(joinCode?: string): Promise<void> {
    this.callbacks.onState("connecting", "Connecting to signaling server...");
    const config = await fetchP2PConfig();
    const pc = await this.setupPeerConnection(config.iceServers);

    const ws = new WebSocket(getWsUrl(config.signalingPath));
    this.ws = ws;

    ws.onopen = () => {
      if (this.role === "sender") {
        ws.send(JSON.stringify({ type: "create" }));
      } else {
        ws.send(JSON.stringify({ type: "join", code: (joinCode ?? "").trim().toUpperCase() }));
      }
    };

    ws.onerror = () => {
      this.callbacks.onState("error", "Signaling WebSocket connection failed.");
    };

    ws.onmessage = async (event) => {
      try {
        const msg = JSON.parse(event.data as string) as {
          type: string;
          code?: string;
          error?: string;
          payload?: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
        };

        if (msg.type === "error") {
          this.callbacks.onState("error", msg.error || "Signaling error");
          return;
        }

        if (msg.type === "created" && msg.code) {
          this.callbacks.onRoomCode(msg.code);
          this.callbacks.onState("waiting", "Share the 6-character code with your recipient.");
          return;
        }

        if (msg.type === "joined" && msg.code) {
          this.callbacks.onRoomCode(msg.code);
          this.callbacks.onState("handshaking", "Connected to room. Negotiating encrypted channel...");
          return;
        }

        if (msg.type === "peer-joined") {
          this.callbacks.onState("handshaking", "Peer joined! Negotiating DTLS WebRTC channel...");
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          this.localSdp = offer.sdp ?? "";
          this.sendSignal({ sdp: offer });
          return;
        }

        if (msg.type === "peer-left") {
          this.callbacks.onState("error", "Peer left the room.");
          return;
        }

        if (msg.type === "signal" && msg.payload) {
          if (msg.payload.sdp) {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.payload.sdp));
            this.remoteSdp = msg.payload.sdp.sdp ?? "";

            if (msg.payload.sdp.type === "offer") {
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              this.localSdp = answer.sdp ?? "";
              this.sendSignal({ sdp: answer });
            }

            if (this.localSdp && this.remoteSdp) {
              const digits = await computeSafetyDigits(this.localSdp, this.remoteSdp);
              this.callbacks.onSafetyCode(digits);
            }
          } else if (msg.payload.candidate) {
            await pc.addIceCandidate(new RTCIceCandidate(msg.payload.candidate));
          }
        }
      } catch (err) {
        this.callbacks.onState(
          "error",
          err instanceof Error ? err.message : "P2P handshake failed"
        );
      }
    };
  }

  async sendFile(file: File): Promise<void> {
    if (!this.dc || this.dc.readyState !== "open") {
      throw new Error("P2P channel is not connected yet.");
    }

    const dc = this.dc;
    this.callbacks.onState("transferring", `Preparing ${file.name}...`);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const digest = await sha256Hex(bytes);

    dc.send(
      JSON.stringify({
        kind: "file-start",
        name: file.name,
        mime: file.type || "application/octet-stream",
        size: bytes.byteLength,
        sha256: digest,
      })
    );

    let offset = 0;
    while (offset < bytes.byteLength) {
      if (dc.bufferedAmount > BUFFER_THRESHOLD) {
        await new Promise<void>((resolve) => {
          dc.bufferedAmountLowThreshold = BUFFER_THRESHOLD / 2;
          dc.onbufferedamountlow = () => resolve();
        });
      }
      const end = Math.min(offset + CHUNK_BYTES, bytes.byteLength);
      const slice = new Uint8Array(end - offset);
      slice.set(bytes.subarray(offset, end));
      dc.send(slice.buffer);
      offset = end;
      const pct = Math.round((offset / bytes.byteLength) * 100);
      this.callbacks.onProgress(`Sending ${file.name}`, pct);
    }

    dc.send(JSON.stringify({ kind: "file-end" }));
    this.callbacks.onState("done", `Sent ${file.name} directly (0 bytes stored on server)!`);
  }

  close(): void {
    try {
      this.ws?.send(JSON.stringify({ type: "leave" }));
    } catch {
      // Ignore
    }
    this.dc?.close();
    this.pc?.close();
    this.ws?.close();
    this.dc = null;
    this.pc = null;
    this.ws = null;
  }
}
