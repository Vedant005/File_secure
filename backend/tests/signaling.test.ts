import { describe, it, expect, afterEach } from "vitest";
import * as http from "http";
import type { AddressInfo } from "net";
import { WebSocket } from "ws";
import { attachSignalingServer, type SignalingHandle } from "../src/services/signaling";

function waitMessage(ws: WebSocket): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const onMsg = (raw: WebSocket.RawData) => {
      cleanup();
      resolve(JSON.parse(raw.toString()));
    };
    const onErr = (err: Error) => {
      cleanup();
      reject(err);
    };
    const cleanup = () => {
      ws.off("message", onMsg);
      ws.off("error", onErr);
    };
    ws.on("message", onMsg);
    ws.on("error", onErr);
  });
}

function openWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once("open", () => resolve(ws));
    ws.once("error", reject);
  });
}

describe("WebSocket P2P signaling server", () => {
  let server: http.Server | null = null;
  let signaling: SignalingHandle | null = null;
  const sockets: WebSocket[] = [];

  afterEach(async () => {
    for (const s of sockets.splice(0)) {
      if (s.readyState === WebSocket.OPEN) s.close();
    }
    if (signaling) {
      await signaling.close();
      signaling = null;
    }
    if (server) {
      await new Promise<void>((r) => server!.close(() => r()));
      server = null;
    }
  });

  it("creates 6-char room, pairs sender & receiver, relays signal, and rejects 3rd peer", async () => {
    server = http.createServer();
    signaling = attachSignalingServer(server);
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    const url = `ws://127.0.0.1:${port}/ws`;

    const sender = await openWs(url);
    const receiver = await openWs(url);
    const intruder = await openWs(url);
    sockets.push(sender, receiver, intruder);

    const createdPromise = waitMessage(sender);
    sender.send(JSON.stringify({ type: "create" }));
    const created = await createdPromise;
    expect(created.type).toBe("created");
    const code = String(created.code);
    expect(code).toMatch(/^[A-Z2-9]{6}$/);

    const senderNotified = waitMessage(sender);
    const receiverJoined = waitMessage(receiver);
    receiver.send(JSON.stringify({ type: "join", code }));
    expect((await receiverJoined).type).toBe("joined");
    expect((await senderNotified).type).toBe("peer-joined");

    // 3rd peer must be rejected
    const intruderErr = waitMessage(intruder);
    intruder.send(JSON.stringify({ type: "join", code }));
    expect((await intruderErr).type).toBe("error");

    // Relay SDP offer sender -> receiver
    const receivedOffer = waitMessage(receiver);
    sender.send(
      JSON.stringify({ type: "signal", payload: { sdp: "fake-offer-sdp", type: "offer" } })
    );
    const relayed = await receivedOffer;
    expect(relayed.type).toBe("signal");
    expect(relayed.from).toBe("sender");
    expect((relayed.payload as { sdp: string }).sdp).toBe("fake-offer-sdp");

    // Invalid JSON returns structured error
    const badJsonResp = waitMessage(sender);
    sender.send("{not-valid-json");
    expect((await badJsonResp).type).toBe("error");
  });
});
