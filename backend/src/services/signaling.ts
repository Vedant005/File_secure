import * as crypto from "crypto";
import type { Server as HttpServer } from "http";
import { WebSocket, WebSocketServer } from "ws";

interface PeerSocket extends WebSocket {
  isAlive?: boolean;
  roomCode?: string;
  role?: "sender" | "receiver";
  clientIp?: string;
}

interface Room {
  code: string;
  sender?: PeerSocket;
  receiver?: PeerSocket;
  createdAt: number;
}

type IncomingMessage =
  | { type: "create" }
  | { type: "join"; code?: string }
  | { type: "signal"; payload?: unknown }
  | { type: "leave" };

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // No ambiguous 0/O/1/I
const ROOM_TTL_MS = 15 * 60 * 1000;
const HEARTBEAT_INTERVAL_MS = 30 * 1000;
const MAX_PAYLOAD_BYTES = 64 * 1024;
const MAX_CONNECTIONS_PER_IP = 20;
const MAX_MESSAGES_PER_MIN = 120;

function generateRoomCode(length = 6): string {
  const bytes = crypto.randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

function sendJson(ws: WebSocket, msg: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

export interface SignalingHandle {
  wss: WebSocketServer;
  close: () => Promise<void>;
  getActiveRoomCount: () => number;
}

/**
 * Ephemeral in-memory WebSocket signaling server for direct browser-to-browser WebRTC P2P.
 * Never receives or stores file bytes — only relays SDP offers/answers and ICE candidates.
 */
export function attachSignalingServer(server: HttpServer): SignalingHandle {
  const wss = new WebSocketServer({
    server,
    path: "/ws",
    maxPayload: MAX_PAYLOAD_BYTES,
  });

  const rooms = new Map<string, Room>();
  const ipConnections = new Map<string, number>();

  const removePeerFromRoom = (ws: PeerSocket) => {
    const code = ws.roomCode;
    if (!code) return;
    const room = rooms.get(code);
    ws.roomCode = undefined;
    if (!room) return;

    const peer = ws.role === "sender" ? room.receiver : room.sender;
    if (ws.role === "sender" && room.sender === ws) room.sender = undefined;
    if (ws.role === "receiver" && room.receiver === ws) room.receiver = undefined;
    ws.role = undefined;

    if (peer) {
      sendJson(peer, { type: "peer-left", code });
    }
    if (!room.sender && !room.receiver) {
      rooms.delete(code);
    }
  };

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      if (now - room.createdAt > ROOM_TTL_MS) {
        if (room.sender) {
          sendJson(room.sender, { type: "error", error: "Room expired" });
          room.sender.close(1000, "Room expired");
        }
        if (room.receiver) {
          sendJson(room.receiver, { type: "error", error: "Room expired" });
          room.receiver.close(1000, "Room expired");
        }
        rooms.delete(code);
      }
    }

    for (const client of wss.clients) {
      const peer = client as PeerSocket;
      if (peer.isAlive === false) {
        removePeerFromRoom(peer);
        peer.terminate();
        continue;
      }
      peer.isAlive = false;
      peer.ping();
    }
  }, HEARTBEAT_INTERVAL_MS);

  cleanupTimer.unref?.();

  wss.on("connection", (rawWs, req) => {
    const ws = rawWs as PeerSocket;
    const ip =
      (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim() ||
      req.socket.remoteAddress ||
      "unknown";
    const activeCount = ipConnections.get(ip) ?? 0;

    if (activeCount >= MAX_CONNECTIONS_PER_IP) {
      sendJson(ws, { type: "error", error: "Too many connections from this IP" });
      ws.close(1013, "Rate limited");
      return;
    }

    ipConnections.set(ip, activeCount + 1);
    ws.clientIp = ip;
    ws.isAlive = true;

    let msgCount = 0;
    let windowStart = Date.now();

    ws.on("pong", () => {
      ws.isAlive = true;
    });

    ws.on("message", (data) => {
      const now = Date.now();
      if (now - windowStart > 60_000) {
        windowStart = now;
        msgCount = 0;
      }
      msgCount++;
      if (msgCount > MAX_MESSAGES_PER_MIN) {
        sendJson(ws, { type: "error", error: "Signaling rate limit exceeded" });
        return;
      }

      let msg: IncomingMessage;
      try {
        msg = JSON.parse(data.toString()) as IncomingMessage;
      } catch {
        sendJson(ws, { type: "error", error: "Invalid JSON signaling message" });
        return;
      }

      if (!msg || typeof msg !== "object" || !("type" in msg)) {
        sendJson(ws, { type: "error", error: "Missing message type" });
        return;
      }

      if (msg.type === "create") {
        removePeerFromRoom(ws);
        let code = generateRoomCode(6);
        while (rooms.has(code)) {
          code = generateRoomCode(6);
        }
        const room: Room = { code, sender: ws, createdAt: Date.now() };
        rooms.set(code, room);
        ws.roomCode = code;
        ws.role = "sender";
        sendJson(ws, { type: "created", code, expiresInSec: ROOM_TTL_MS / 1000 });
        return;
      }

      if (msg.type === "join") {
        const code = typeof msg.code === "string" ? msg.code.trim().toUpperCase() : "";
        if (!code || code.length !== 6) {
          sendJson(ws, { type: "error", error: "Invalid 6-character pairing code" });
          return;
        }
        const room = rooms.get(code);
        if (!room || Date.now() - room.createdAt > ROOM_TTL_MS) {
          sendJson(ws, { type: "error", error: "Room not found or expired" });
          return;
        }
        if (room.receiver && room.receiver !== ws) {
          sendJson(ws, { type: "error", error: "Room is already full (2 peers max)" });
          return;
        }
        if (room.sender === ws) {
          sendJson(ws, { type: "error", error: "Sender cannot join its own room as receiver" });
          return;
        }

        removePeerFromRoom(ws);
        room.receiver = ws;
        ws.roomCode = code;
        ws.role = "receiver";
        sendJson(ws, { type: "joined", code });
        if (room.sender) {
          sendJson(room.sender, { type: "peer-joined", code });
        }
        return;
      }

      if (msg.type === "signal") {
        if (!ws.roomCode || !ws.role) {
          sendJson(ws, { type: "error", error: "Join or create a room first" });
          return;
        }
        const room = rooms.get(ws.roomCode);
        if (!room) {
          sendJson(ws, { type: "error", error: "Room no longer exists" });
          return;
        }
        const target = ws.role === "sender" ? room.receiver : room.sender;
        if (!target) {
          sendJson(ws, { type: "error", error: "Peer is not connected yet" });
          return;
        }
        sendJson(target, { type: "signal", from: ws.role, payload: msg.payload });
        return;
      }

      if (msg.type === "leave") {
        removePeerFromRoom(ws);
        sendJson(ws, { type: "left" });
        return;
      }

      sendJson(ws, { type: "error", error: "Unknown signaling message type" });
    });

    ws.on("close", () => {
      removePeerFromRoom(ws);
      const current = ipConnections.get(ip) ?? 1;
      if (current <= 1) ipConnections.delete(ip);
      else ipConnections.set(ip, current - 1);
    });
  });

  return {
    wss,
    getActiveRoomCount: () => rooms.size,
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(cleanupTimer);
        for (const client of wss.clients) {
          client.close(1001, "Server shutting down");
        }
        wss.close(() => resolve());
      }),
  };
}
