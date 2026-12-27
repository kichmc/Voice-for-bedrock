import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { db } from "./db";
import {
  createDeviceToken,
  hashDeviceToken,
  normalizeGamertag,
  tokenMatchesHash
} from "./device-auth";

const port = Number(process.env.PORT || 3000);
const adminToken = process.env.CONTROL_PLANE_ADMIN_TOKEN || "";

type ServerRow = {
  id: string;
  name: string;
  room_code: string;
  created_at: string;
};

type DeviceRow = {
  id: string;
  gamertag: string;
  device_token_hash: string | null;
  status: "active" | "revoked";
  created_at: string;
  last_seen_at: string | null;
};

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" }
  });
}

function authorized(request: Request): boolean {
  if (!adminToken) return false;
  const header = request.headers.get("authorization") || "";
  if (!header.startsWith("Bearer ")) return false;
  const supplied = Buffer.from(header.slice(7));
  const expected = Buffer.from(adminToken);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function createRoomCode(): string {
  return `VC-${randomBytes(5).toString("hex").toUpperCase()}`;
}

function registerServer(externalKey: string, name: string): ServerRow {
  const transaction = db.transaction(() => {
    const existing = db.query<ServerRow, [string]>(`
      SELECT s.id, s.name, r.room_code, r.created_at
      FROM servers s JOIN rooms r ON r.server_id = s.id
      WHERE s.external_key = ?
    `).get(externalKey);

    if (existing) {
      if (existing.name !== name) {
        db.query("UPDATE servers SET name = ? WHERE id = ?").run(name, existing.id);
        existing.name = name;
      }
      return existing;
    }

    const serverId = randomUUID();
    const createdAt = new Date().toISOString();
    db.query("INSERT INTO servers (id, external_key, name, created_at) VALUES (?, ?, ?, ?)")
      .run(serverId, externalKey, name, createdAt);

    for (let attempt = 0; attempt < 8; attempt++) {
      const roomCode = createRoomCode();
      try {
        db.query("INSERT INTO rooms (id, server_id, room_code, created_at) VALUES (?, ?, ?, ?)")
          .run(randomUUID(), serverId, roomCode, createdAt);
        return { id: serverId, name, room_code: roomCode, created_at: createdAt };
      } catch (error) {
        if (!(error instanceof Error) || !error.message.includes("rooms.room_code")) throw error;
      }
    }
    throw new Error("Could not allocate a unique room code");
  });

  return transaction();
}

// Small per-process registration throttle. Production hosting should also
// apply a durable edge rate limit because this counter resets on restart.
const registrationAttempts = new Map<string, { count: number; resetAt: number }>();
function registrationAllowed(ip: string): boolean {
  const now = Date.now();
  const current = registrationAttempts.get(ip);
  if (!current || current.resetAt <= now) {
    registrationAttempts.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 });
    return true;
  }
  if (current.count >= 5) return false;
  current.count++;
  return true;
}

function deviceFromRequest(request: Request): DeviceRow | null {
  const deviceId = request.headers.get("x-device-id") || "";
  const authorizationHeader = request.headers.get("authorization") || "";
  if (!deviceId || !authorizationHeader.startsWith("Bearer ")) return null;

  const token = authorizationHeader.slice(7);
  if (token.length < 40 || token.length > 128) return null;

  const device = db.query<DeviceRow, [string]>(`
    SELECT id, gamertag, device_token_hash, status, created_at, last_seen_at
    FROM devices WHERE id = ?
  `).get(deviceId);

  if (!device || device.status !== "active" || !device.device_token_hash) return null;
  if (!tokenMatchesHash(token, device.device_token_hash)) return null;

  db.query("UPDATE devices SET last_seen_at = ? WHERE id = ?")
    .run(new Date().toISOString(), device.id);
  return device;
}

const server = Bun.serve({
  port,
  async fetch(request) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      try {
        db.query("SELECT 1").get();
        return json({ ok: true, service: "voice-for-bedrock-control-plane" });
      } catch {
        return json({ ok: false, error: "database_unavailable" }, 503);
      }
    }

    if (request.method === "POST" && url.pathname === "/v1/admin/servers") {
      if (!authorized(request)) return json({ error: "unauthorized" }, 401);

      let body: unknown;
      try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
      if (!body || typeof body !== "object") return json({ error: "invalid_request" }, 400);

      const input = body as Record<string, unknown>;
      const externalKey = typeof input.serverKey === "string" ? input.serverKey.trim() : "";
      const name = typeof input.serverName === "string" ? input.serverName.trim() : "";
      if (externalKey.length < 8 || externalKey.length > 128) {
        return json({ error: "serverKey_must_be_8_to_128_characters" }, 400);
      }
      if (!name || name.length > 64) return json({ error: "serverName_must_be_1_to_64_characters" }, 400);

      try {
        const result = registerServer(externalKey, name);
        return json({
          serverId: result.id,
          serverName: result.name,
          roomId: result.room_code,
          createdAt: result.created_at
        }, 201);
      } catch {
        return json({ error: "server_registration_failed" }, 500);
      }
    }

    if (request.method === "POST" && url.pathname === "/v1/devices/register") {
      const ip = server.requestIP(request)?.address || "unknown";
      if (!registrationAllowed(ip)) return json({ error: "registration_rate_limited" }, 429);

      let body: unknown;
      try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
      if (!body || typeof body !== "object") return json({ error: "invalid_request" }, 400);

      const gamertag = normalizeGamertag((body as Record<string, unknown>).gamertag);
      if (!gamertag) return json({ error: "gamertag_must_be_1_to_16_characters" }, 400);

      const deviceId = randomUUID();
      const accessToken = createDeviceToken();
      const createdAt = new Date().toISOString();
      try {
        db.query(`
          INSERT INTO devices (id, gamertag, device_token_hash, status, created_at)
          VALUES (?, ?, ?, 'active', ?)
        `).run(deviceId, gamertag, hashDeviceToken(accessToken), createdAt);
      } catch {
        return json({ error: "device_registration_failed" }, 500);
      }

      // The raw credential is returned once. Only its SHA-256 hash is stored.
      return json({
        deviceId,
        accessToken,
        gamertag,
        identityStatus: "unverified",
        createdAt
      }, 201);
    }

    if (url.pathname === "/v1/devices/me" && request.method === "GET") {
      const device = deviceFromRequest(request);
      if (!device) return json({ error: "unauthorized" }, 401);
      return json({
        deviceId: device.id,
        gamertag: device.gamertag,
        status: device.status,
        identityStatus: "unverified",
        createdAt: device.created_at
      });
    }

    if (url.pathname === "/v1/devices/me/gamertag" && request.method === "PATCH") {
      const device = deviceFromRequest(request);
      if (!device) return json({ error: "unauthorized" }, 401);

      let body: unknown;
      try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
      if (!body || typeof body !== "object") return json({ error: "invalid_request" }, 400);
      const gamertag = normalizeGamertag((body as Record<string, unknown>).gamertag);
      if (!gamertag) return json({ error: "gamertag_must_be_1_to_16_characters" }, 400);

      db.query("UPDATE devices SET gamertag = ? WHERE id = ?").run(gamertag, device.id);
      return json({ deviceId: device.id, gamertag, identityStatus: "unverified" });
    }

    if (url.pathname === "/v1/devices/me" && request.method === "DELETE") {
      const device = deviceFromRequest(request);
      if (!device) return json({ error: "unauthorized" }, 401);
      db.query("UPDATE devices SET status = 'revoked', device_token_hash = NULL WHERE id = ?")
        .run(device.id);
      return json({ revoked: true });
    }

    return json({ error: "not_found" }, 404);
  }
});

console.log(`Voice-for-bedrock control plane listening on port ${server.port}`);
