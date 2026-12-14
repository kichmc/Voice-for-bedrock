import { DurableObject } from "cloudflare:workers";

const ROOM_NAME = "main-voice-room";
const MAX_PLAYERS = 6;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/ws") {
      return new Response("Not found", { status: 404 });
    }
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("WebSocket upgrade required", { status: 426 });
    }

    // Require a private shared-room token before allocating a room connection.
    // Store ROOM_TOKEN as a Worker secret; never commit its value to this project.
    const expectedToken = env.ROOM_TOKEN;
    const suppliedHeader = request.headers.get("Authorization") || "";
    const suppliedToken = suppliedHeader.startsWith("Bearer ")
      ? suppliedHeader.slice(7)
      : "";
    if (!expectedToken || !suppliedToken || suppliedToken !== expectedToken) {
      return new Response("Unauthorized", { status: 401 });
    }

    const rawName = (url.searchParams.get("name") || "").trim();
    if (!rawName || rawName.length > 32) {
      return new Response("Player name must be 1-32 characters", { status: 400 });
    }
    const name = rawName;

    const id = env.MAIN_ROOM.idFromName(ROOM_NAME);
    const forwarded = new Request(request);
    forwarded.headers.set("x-player-name", name);
    return env.MAIN_ROOM.get(id).fetch(forwarded);
  }
};

export class MainVoiceRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx;
  }

  async fetch(request) {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const name = request.headers.get("x-player-name") || "Player";
    const sockets = this.ctx.getWebSockets();

    if (sockets.length >= MAX_PLAYERS) {
      return new Response("Main Voice Room is full (maximum 6 players)", { status: 409 });
    }

    const clientId = crypto.randomUUID();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ clientId, name });

    const roster = this.ctx.getWebSockets()
      .filter(ws => ws !== server)
      .map(ws => ws.deserializeAttachment())
      .filter(Boolean);

    server.send(JSON.stringify({
      type: "welcome",
      clientId,
      room: "Main Voice Room",
      maxPlayers: MAX_PLAYERS,
      peers: roster
    }));

    this.broadcast({ type: "peer-joined", peer: { clientId, name } }, server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, rawMessage) {
    const sender = ws.deserializeAttachment();
    if (!sender) return;

    let message;
    try {
      message = JSON.parse(typeof rawMessage === "string"
        ? rawMessage
        : new TextDecoder().decode(rawMessage));
    } catch {
      ws.send(JSON.stringify({ type: "error", message: "Invalid JSON message" }));
      return;
    }

    if (message.type === "leave") {
      ws.close(1000, "Player left room");
      return;
    }

    // Only relay WebRTC signaling payloads; audio never passes through this server.
    if (!["offer", "answer", "ice"].includes(message.type)) return;
    if (typeof message.to !== "string" || !message.to || message.to === sender.clientId) return;

    const target = this.ctx.getWebSockets().find(peer => {
      const info = peer.deserializeAttachment();
      return info?.clientId === message.to;
    });
    if (!target) {
      ws.send(JSON.stringify({ type: "error", message: "Target player is no longer connected" }));
      return;
    }

    target.send(JSON.stringify({
      type: message.type,
      from: sender.clientId,
      payload: message.payload
    }));
  }

  async webSocketClose(ws) {
    const peer = ws.deserializeAttachment();
    if (peer) this.broadcast({ type: "peer-left", peer });
  }

  async webSocketError(ws) {
    const peer = ws.deserializeAttachment();
    try { ws.close(1011, "Connection error"); } catch {}
    if (peer) this.broadcast({ type: "peer-left", peer });
  }

  broadcast(message, except = null) {
    const data = JSON.stringify(message);
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === except) continue;
      try { socket.send(data); } catch {}
    }
  }
}
