import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { db } from "./db";

const port = Number(process.env.PORT || 3000);
const adminToken = process.env.CONTROL_PLANE_ADMIN_TOKEN || "";

type ServerRow = {
  id: string;
  name: string;
  room_code: string;
  created_at: string;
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
  // Room codes are identifiers, not credentials. The DB unique constraint
  // is the final authority if a random collision ever occurs.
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
        return {
          id: serverId,
          name,
          room_code: roomCode,
          created_at: createdAt
        };
      } catch (error) {
        // Retry only a room-code collision. Any other DB error must surface.
        if (!(error instanceof Error) || !error.message.includes("rooms.room_code")) throw error;
      }
    }
    throw new Error("Could not allocate a unique room code");
  });

  return transaction();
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
      try {
        body = await request.json();
      } catch {
        return json({ error: "invalid_json" }, 400);
      }

      if (!body || typeof body !== "object") {
        return json({ error: "invalid_request" }, 400);
      }

      const input = body as Record<string, unknown>;
      const externalKey = typeof input.serverKey === "string" ? input.serverKey.trim() : "";
      const name = typeof input.serverName === "string" ? input.serverName.trim() : "";

      if (externalKey.length < 8 || externalKey.length > 128) {
        return json({ error: "serverKey_must_be_8_to_128_characters" }, 400);
      }
      if (!name || name.length > 64) {
        return json({ error: "serverName_must_be_1_to_64_characters" }, 400);
      }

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

    return json({ error: "not_found" }, 404);
  }
});

console.log(`Voice-for-bedrock control plane listening on port ${server.port}`);
