import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { Database } from "bun:sqlite";
import {
  createDeviceToken,
  hashDeviceToken,
  normalizeGamertag,
  tokenMatchesHash
} from "./device-auth";

type ServerRow = { id: string; name: string; room_code: string; created_at: string };
type DeviceRow = {
  id: string;
  gamertag: string;
  device_token_hash: string | null;
  status: "active" | "revoked";
  created_at: string;
  last_seen_at: string | null;
};

type AppOptions = {
  adminToken?: string;
  getClientIp?: (request: Request) => string;
  now?: () => number;
};

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const contentLength = Number(contentLengthHeader);
    if (!Number.isSafeInteger(contentLength) || contentLength < 0 || contentLength > 4096) {
      return null;
    }
  }

  const reader = request.body?.getReader();
  if (!reader) return null;

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > 4096) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }

    const body = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }

    const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    try { await reader.cancel(); } catch {}
    return null;
  } finally {
    reader.releaseLock();
  }
}

function authorized(request: Request, adminToken: string): boolean {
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

function registerServer(database: Database, externalKey: string, name: string): ServerRow {
  return database.transaction(() => {
    const existing = database.query<ServerRow, [string]>(`
      SELECT s.id, s.name, r.room_code, r.created_at
      FROM servers s JOIN rooms r ON r.server_id = s.id
      WHERE s.external_key = ?
    `).get(externalKey);

    if (existing) {
      if (existing.name !== name) {
        database.query("UPDATE servers SET name = ? WHERE id = ?").run(name, existing.id);
        existing.name = name;
      }
      return existing;
    }

    const serverId = randomUUID();
    const createdAt = new Date().toISOString();
    database.query("INSERT INTO servers (id, external_key, name, created_at) VALUES (?, ?, ?, ?)")
      .run(serverId, externalKey, name, createdAt);

    for (let attempt = 0; attempt < 8; attempt++) {
      const roomCode = createRoomCode();
      try {
        database.query("INSERT INTO rooms (id, server_id, room_code, created_at) VALUES (?, ?, ?, ?)")
          .run(randomUUID(), serverId, roomCode, createdAt);
        return { id: serverId, name, room_code: roomCode, created_at: createdAt };
      } catch (error) {
        if (!(error instanceof Error) || !error.message.includes("rooms.room_code")) throw error;
      }
    }
    throw new Error("Could not allocate a unique room code");
  })();
}

export function createApp(database: Database, options: AppOptions = {}) {
  const adminToken = options.adminToken || "";
  const getClientIp = options.getClientIp || (() => "unknown");
  const now = options.now || Date.now;
  const registrationAttempts = new Map<string, { count: number; resetAt: number }>();
  let throttleChecks = 0;

  function registrationAllowed(ip: string): boolean {
    const timestamp = now();
    if ((++throttleChecks % 100) === 0) {
      for (const [key, value] of registrationAttempts) {
        if (value.resetAt <= timestamp) registrationAttempts.delete(key);
      }
    }
    const current = registrationAttempts.get(ip);
    if (!current || current.resetAt <= timestamp) {
      if (registrationAttempts.size >= 10000) return false;
      registrationAttempts.set(ip, { count: 1, resetAt: timestamp + 10 * 60 * 1000 });
      return true;
    }
    if (current.count >= 5) return false;
    current.count++;
    return true;
  }

  function authenticateDevice(request: Request): DeviceRow | null {
    const deviceId = request.headers.get("x-device-id") || "";
    const authorizationHeader = request.headers.get("authorization") || "";
    if (!deviceId || !authorizationHeader.startsWith("Bearer ")) return null;
    const token = authorizationHeader.slice(7);
    if (token.length < 40 || token.length > 128) return null;

    const device = database.query<DeviceRow, [string]>(`
      SELECT id, gamertag, device_token_hash, status, created_at, last_seen_at
      FROM devices WHERE id = ?
    `).get(deviceId);

    if (!device || device.status !== "active" || !device.device_token_hash) return null;
    if (!tokenMatchesHash(token, device.device_token_hash)) return null;
    database.query("UPDATE devices SET last_seen_at = ? WHERE id = ?")
      .run(new Date(now()).toISOString(), device.id);
    return device;
  }

  return async function handleRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      try {
        database.query("SELECT 1").get();
        return json({ ok: true, service: "voice-for-bedrock-control-plane" });
      } catch {
        return json({ ok: false, error: "database_unavailable" }, 503);
      }
    }

    if (request.method === "POST" && url.pathname === "/v1/admin/servers") {
      if (!authorized(request, adminToken)) return json({ error: "unauthorized" }, 401);
      const input = await readJsonObject(request);
      if (!input) return json({ error: "invalid_json_or_request_too_large" }, 400);
      const externalKey = typeof input.serverKey === "string" ? input.serverKey.trim() : "";
      const name = typeof input.serverName === "string" ? input.serverName.trim() : "";
      if (externalKey.length < 8 || externalKey.length > 128) {
        return json({ error: "serverKey_must_be_8_to_128_characters" }, 400);
      }
      if (!name || name.length > 64) return json({ error: "serverName_must_be_1_to_64_characters" }, 400);
      try {
        const result = registerServer(database, externalKey, name);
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
      const input = await readJsonObject(request);
      if (!input) return json({ error: "invalid_json_or_request_too_large" }, 400);
      const gamertag = normalizeGamertag(input.gamertag);
      if (!gamertag) return json({ error: "gamertag_must_be_1_to_16_characters" }, 400);
      if (!registrationAllowed(getClientIp(request))) {
        return json({ error: "registration_rate_limited" }, 429);
      }

      const deviceId = randomUUID();
      const accessToken = createDeviceToken();
      const createdAt = new Date(now()).toISOString();
      try {
        database.query(`
          INSERT INTO devices (id, gamertag, device_token_hash, status, created_at)
          VALUES (?, ?, ?, 'active', ?)
        `).run(deviceId, gamertag, hashDeviceToken(accessToken), createdAt);
      } catch {
        return json({ error: "device_registration_failed" }, 500);
      }
      return json({
        deviceId,
        accessToken,
        gamertag,
        identityStatus: "unverified",
        createdAt
      }, 201);
    }

    if (url.pathname === "/v1/devices/me" && request.method === "GET") {
      const device = authenticateDevice(request);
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
      const device = authenticateDevice(request);
      if (!device) return json({ error: "unauthorized" }, 401);
      const input = await readJsonObject(request);
      if (!input) return json({ error: "invalid_json_or_request_too_large" }, 400);
      const gamertag = normalizeGamertag(input.gamertag);
      if (!gamertag) return json({ error: "gamertag_must_be_1_to_16_characters" }, 400);
      // Re-check the credential in the UPDATE itself. The request body is read
      // after initial authentication, so the device may have been revoked meanwhile.
      const accessToken = (request.headers.get("authorization") || "").slice(7);
      const update = database.query("UPDATE devices SET gamertag = ? WHERE id = ? AND status = 'active' AND device_token_hash = ?")
        .run(gamertag, device.id, hashDeviceToken(accessToken));
      if (update.changes !== 1) return json({ error: "unauthorized" }, 401);
      return json({ deviceId: device.id, gamertag, identityStatus: "unverified" });
    }

    if (url.pathname === "/v1/devices/me" && request.method === "DELETE") {
      const device = authenticateDevice(request);
      if (!device) return json({ error: "unauthorized" }, 401);
      database.query("UPDATE devices SET status = 'revoked', device_token_hash = NULL WHERE id = ?")
        .run(device.id);
      return json({ revoked: true });
    }

    return json({ error: "not_found" }, 404);
  };
}
