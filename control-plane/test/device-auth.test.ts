import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/app";
import { initializeDatabase } from "../src/db";
import {
  createDeviceToken,
  hashDeviceToken,
  normalizeGamertag,
  tokenMatchesHash
} from "../src/device-auth";

let database: Database;
let app: ReturnType<typeof createApp>;
let clockNow: number;

beforeEach(() => {
  clockNow = Date.now();
  database = new Database(":memory:");
  initializeDatabase(database);
  app = createApp(database, { adminToken: "test-admin-token", getClientIp: () => "127.0.0.1", now: () => clockNow });
});

afterEach(() => database.close());

function request(path: string, init: RequestInit = {}) {
  return app(new Request(`http://localhost${path}`, init));
}

describe("device credential helpers", () => {
  test("creates unique high-entropy URL-safe credentials", () => {
    const first = createDeviceToken();
    const second = createDeviceToken();
    expect(first.length).toBeGreaterThanOrEqual(40);
    expect(first).not.toBe(second);
    expect(first).toMatch(/^[A-Za-z0-9_-]+$/u);
  });

  test("hashes credentials and compares them safely", () => {
    const token = createDeviceToken();
    const hash = hashDeviceToken(token);
    expect(hash).toMatch(/^[a-f0-9]{64}$/u);
    expect(tokenMatchesHash(token, hash)).toBe(true);
    expect(tokenMatchesHash("wrong-token", hash)).toBe(false);
    expect(tokenMatchesHash(token, "not-a-hash")).toBe(false);
  });

  test("normalizes gamertags and rejects empty, long, and control-character values", () => {
    expect(normalizeGamertag("  PlayerOne  ")).toBe("PlayerOne");
    expect(normalizeGamertag("")).toBeNull();
    expect(normalizeGamertag("12345678901234567")).toBeNull();
    expect(normalizeGamertag("bad\nname")).toBeNull();
    expect(normalizeGamertag(42)).toBeNull();
  });
});

describe("device registration API", () => {
  test("registers a device and stores only the token hash", async () => {
    const response = await request("/v1/devices/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ gamertag: "PlayerOne" })
    });
    expect(response.status).toBe(201);
    const result = await response.json() as { deviceId: string; accessToken: string; identityStatus: string };
    expect(result.deviceId.length).toBeGreaterThan(10);
    expect(result.accessToken.length).toBeGreaterThanOrEqual(40);
    expect(result.identityStatus).toBe("unverified");

    const row = database.query<{ device_token_hash: string }, [string]>(
      "SELECT device_token_hash FROM devices WHERE id = ?"
    ).get(result.deviceId);
    expect(row?.device_token_hash).toBe(hashDeviceToken(result.accessToken));
    expect(row?.device_token_hash).not.toBe(result.accessToken);
  });

  test("requires valid device credentials and supports profile update and revocation", async () => {
    const created = await request("/v1/devices/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ gamertag: "PlayerOne" })
    });
    const credentials = await created.json() as { deviceId: string; accessToken: string };
    const headers = {
      "x-device-id": credentials.deviceId,
      authorization: `Bearer ${credentials.accessToken}`
    };

    expect((await request("/v1/devices/me", { headers })).status).toBe(200);
    expect((await request("/v1/devices/me", {
      headers: { ...headers, authorization: "Bearer invalid-token" }
    })).status).toBe(401);

    const updated = await request("/v1/devices/me/gamertag", {
      method: "PATCH",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ gamertag: "PlayerTwo" })
    });
    expect(updated.status).toBe(200);
    expect((await updated.json() as { gamertag: string }).gamertag).toBe("PlayerTwo");

    const revoked = await request("/v1/devices/me", { method: "DELETE", headers });
    expect(revoked.status).toBe(200);
    expect((await request("/v1/devices/me", { headers })).status).toBe(401);
  });

  test("rejects malformed JSON and non-object JSON bodies", async () => {
    for (const body of ["{", "null", "[]", '"text"']) {
      const response = await request("/v1/devices/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body
      });
      expect(response.status).toBe(400);
    }
    const count = database.query<{ count: number }, []>(
      "SELECT COUNT(*) AS count FROM devices"
    ).get();
    expect(count?.count).toBe(0);
  });

  test("does not allow one device token to authenticate as another device", async () => {
    const register = async (gamertag: string) => {
      const response = await request("/v1/devices/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ gamertag })
      });
      return await response.json() as { deviceId: string; accessToken: string };
    };
    const first = await register("PlayerOne");
    const second = await register("PlayerTwo");
    const response = await request("/v1/devices/me", {
      headers: {
        "x-device-id": second.deviceId,
        authorization: `Bearer ${first.accessToken}`
      }
    });
    expect(response.status).toBe(401);
  });

  test("does not allow a profile update to race with device revocation", async () => {
    const created = await request("/v1/devices/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ gamertag: "PlayerOne" })
    });
    const credentials = await created.json() as { deviceId: string; accessToken: string };
    const headers = {
      "x-device-id": credentials.deviceId,
      authorization: `Bearer ${credentials.accessToken}`,
      "content-type": "application/json"
    };

    let releaseBody!: () => void;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        releaseBody = () => {
          controller.enqueue(new TextEncoder().encode(JSON.stringify({ gamertag: "ChangedName" })));
          controller.close();
        };
      }
    });
    const pendingUpdate = app(new Request("http://localhost/v1/devices/me/gamertag", {
      method: "PATCH",
      headers,
      body,
      duplex: "half"
    } as RequestInit));

    // Let the handler authenticate, then pause while it awaits the request body.
    await new Promise((resolve) => setTimeout(resolve, 0));
    database.query("UPDATE devices SET status = 'revoked', device_token_hash = NULL WHERE id = ?")
      .run(credentials.deviceId);
    releaseBody();

    expect((await pendingUpdate).status).toBe(401);
    const row = database.query<{ gamertag: string; status: string }, [string]>(
      "SELECT gamertag, status FROM devices WHERE id = ?"
    ).get(credentials.deviceId);
    expect(row).toEqual({ gamertag: "PlayerOne", status: "revoked" });
  });
  test("revoked credentials cannot update a profile or be revoked again", async () => {
    const created = await request("/v1/devices/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ gamertag: "PlayerOne" })
    });
    const credentials = await created.json() as { deviceId: string; accessToken: string };
    const headers = {
      "x-device-id": credentials.deviceId,
      authorization: `Bearer ${credentials.accessToken}`
    };
    expect((await request("/v1/devices/me", { method: "DELETE", headers })).status).toBe(200);
    expect((await request("/v1/devices/me/gamertag", {
      method: "PATCH",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ gamertag: "ChangedName" })
    })).status).toBe(401);
    expect((await request("/v1/devices/me", { method: "DELETE", headers })).status).toBe(401);
    const row = database.query<{ gamertag: string; status: string }, [string]>(
      "SELECT gamertag, status FROM devices WHERE id = ?"
    ).get(credentials.deviceId);
    expect(row).toEqual({ gamertag: "PlayerOne", status: "revoked" });
  });

  test("rejects oversized request bodies even without a Content-Length header", async () => {
    const oversizedBody = JSON.stringify({
      gamertag: "PlayerOne",
      padding: "x".repeat(5000)
    });
    const response = await request("/v1/devices/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: oversizedBody
    });
    expect(response.status).toBe(400);
    const count = database.query<{ count: number }, []>(
      "SELECT COUNT(*) AS count FROM devices"
    ).get();
    expect(count?.count).toBe(0);
  });

  test("rejects invalid input and limits repeated registrations", async () => {
    expect((await request("/v1/devices/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ gamertag: "" })
    })).status).toBe(400);

    for (let i = 0; i < 5; i++) {
      const response = await request("/v1/devices/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ gamertag: `Player${i}` })
      });
      expect(response.status).toBe(201);
    }
    const limited = await request("/v1/devices/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ gamertag: "Sixth" })
    });
    expect(limited.status).toBe(429);
  });

  test("assigns one stable permanent room per server and a different room to another server", async () => {
    const provision = (serverKey: string, serverName: string) => request("/v1/admin/servers", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer test-admin-token"
      },
      body: JSON.stringify({ serverKey, serverName })
    });

    const firstResponse = await provision("server-key-123", "Test Server");
    expect(firstResponse.status).toBe(201);
    const first = await firstResponse.json() as { serverId: string; roomId: string };

    const repeatResponse = await provision("server-key-123", "Renamed Server");
    expect(repeatResponse.status).toBe(201);
    const repeat = await repeatResponse.json() as { serverId: string; roomId: string; serverName: string };
    expect(repeat.serverId).toBe(first.serverId);
    expect(repeat.roomId).toBe(first.roomId);
    expect(repeat.serverName).toBe("Renamed Server");

    // A fresh request handler over the same database simulates a service restart.
    app = createApp(database, { adminToken: "test-admin-token", getClientIp: () => "127.0.0.1" });
    const afterRestartResponse = await provision("server-key-123", "Renamed Server");
    const afterRestart = await afterRestartResponse.json() as { roomId: string };
    expect(afterRestart.roomId).toBe(first.roomId);

    const otherResponse = await provision("different-server-key", "Another Server");
    expect(otherResponse.status).toBe(201);
    const other = await otherResponse.json() as { roomId: string };
    expect(other.roomId).not.toBe(first.roomId);

    const count = database.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM rooms").get();
    expect(count?.count).toBe(2);
  });

  test("keeps server provisioning admin-only", async () => {
    const denied = await request("/v1/admin/servers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ serverKey: "server-key-123", serverName: "Test Server" })
    });
    expect(denied.status).toBe(401);
    const allowed = await request("/v1/admin/servers", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer test-admin-token"
      },
      body: JSON.stringify({ serverKey: "server-key-123", serverName: "Test Server" })
    });
    expect(allowed.status).toBe(201);
  });

  test("keeps the permanent room after closing and reopening the SQLite database", async () => {
    const directory = mkdtempSync(join(tmpdir(), "voice-control-plane-"));
    const databasePath = join(directory, "control-plane.sqlite");
    let firstDatabase: Database | undefined;
    let reopenedDatabase: Database | undefined;

    try {
      firstDatabase = new Database(databasePath);
      initializeDatabase(firstDatabase);
      const firstApp = createApp(firstDatabase, { adminToken: "test-admin-token" });
      const firstResponse = await firstApp(new Request("http://localhost/v1/admin/servers", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer test-admin-token"
        },
        body: JSON.stringify({ serverKey: "persistent-server-key", serverName: "Persistent Server" })
      }));
      expect(firstResponse.status).toBe(201);
      const first = await firstResponse.json() as { serverId: string; roomId: string };
      firstDatabase.close();
      firstDatabase = undefined;

      reopenedDatabase = new Database(databasePath);
      initializeDatabase(reopenedDatabase);
      const reopenedApp = createApp(reopenedDatabase, { adminToken: "test-admin-token" });
      const reopenedResponse = await reopenedApp(new Request("http://localhost/v1/admin/servers", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer test-admin-token"
        },
        body: JSON.stringify({ serverKey: "persistent-server-key", serverName: "Persistent Server" })
      }));
      expect(reopenedResponse.status).toBe(201);
      const reopened = await reopenedResponse.json() as { serverId: string; roomId: string };
      expect(reopened.serverId).toBe(first.serverId);
      expect(reopened.roomId).toBe(first.roomId);
    } finally {
      firstDatabase?.close();
      reopenedDatabase?.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe("A3a verification challenges", () => {
  async function registerDevice(gamertag = "PlayerOne") {
    const response = await request("/v1/devices/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ gamertag })
    });
    expect(response.status).toBe(201);
    return await response.json() as { deviceId: string; accessToken: string };
  }

  function authHeaders(device: { deviceId: string; accessToken: string }) {
    return {
      "x-device-id": device.deviceId,
      authorization: `Bearer ${device.accessToken}`
    };
  }

  test("creates a one-time device-bound code and stores only its hash", async () => {
    const device = await registerDevice();
    const response = await request("/api/verify/challenge", {
      method: "POST",
      headers: { ...authHeaders(device), "content-type": "application/json" },
      body: JSON.stringify({ gamertag: "PlayerOne" })
    });
    expect(response.status).toBe(201);
    const result = await response.json() as {
      challengeId: string; code: string; deviceId: string; gamertag: string;
      status: string; attempts: number; maxAttempts: number; expiresAt: string;
    };
    expect(result.code).toMatch(/^[A-F0-9]{10}$/u);
    expect(result.deviceId).toBe(device.deviceId);
    expect(result.gamertag).toBe("PlayerOne");
    expect(result.status).toBe("pending");
    expect(result.attempts).toBe(0);
    expect(result.maxAttempts).toBe(5);
    expect(Date.parse(result.expiresAt) - clockNow).toBe(5 * 60 * 1000);

    const row = database.query<{ code_hash: string; gamertag: string; device_id: string }, [string]>(
      "SELECT code_hash, gamertag, device_id FROM verification_challenges WHERE id = ?"
    ).get(result.challengeId);
    expect(row?.code_hash).toBe(hashDeviceToken(result.code));
    expect(row?.code_hash).not.toBe(result.code);
    expect(row?.device_id).toBe(device.deviceId);
    expect(row?.gamertag).toBe("PlayerOne");
  });

  test("requires device authentication and matching profile gamertag", async () => {
    const unauthenticated = await request("/api/verify/challenge", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ gamertag: "PlayerOne" })
    });
    expect(unauthenticated.status).toBe(401);

    const device = await registerDevice();
    const mismatch = await request("/api/verify/challenge", {
      method: "POST",
      headers: { ...authHeaders(device), "content-type": "application/json" },
      body: JSON.stringify({ gamertag: "SomeoneElse" })
    });
    expect(mismatch.status).toBe(409);
    const count = database.query<{ count: number }, []>(
      "SELECT COUNT(*) AS count FROM verification_challenges"
    ).get();
    expect(count?.count).toBe(0);
  });

  test("status is visible only to the owning device", async () => {
    const owner = await registerDevice("PlayerOne");
    const other = await registerDevice("PlayerTwo");
    const created = await request("/api/verify/challenge", {
      method: "POST",
      headers: { ...authHeaders(owner), "content-type": "application/json" },
      body: JSON.stringify({ gamertag: "PlayerOne" })
    });
    const challenge = await created.json() as { challengeId: string };

    const denied = await request(`/api/verify/status?challengeId=${challenge.challengeId}`, {
      headers: authHeaders(other)
    });
    expect(denied.status).toBe(404);

    const allowed = await request(`/api/verify/status?challengeId=${challenge.challengeId}`, {
      headers: authHeaders(owner)
    });
    expect(allowed.status).toBe(200);
    const result = await allowed.json() as { status: string; attempts: number; maxAttempts: number };
    expect(result).toEqual({ challengeId: challenge.challengeId, gamertag: "PlayerOne", status: "pending", attempts: 0, maxAttempts: 5, createdAt: expect.any(String), expiresAt: expect.any(String) });
  });

  test("expires a pending challenge after five minutes", async () => {
    const device = await registerDevice();
    const created = await request("/api/verify/challenge", {
      method: "POST",
      headers: { ...authHeaders(device), "content-type": "application/json" },
      body: JSON.stringify({ gamertag: "PlayerOne" })
    });
    const challenge = await created.json() as { challengeId: string; expiresAt: string };
    clockNow += 5 * 60 * 1000 + 1;

    const status = await request(`/api/verify/status?challengeId=${challenge.challengeId}`, {
      headers: authHeaders(device)
    });
    expect(status.status).toBe(200);
    expect((await status.json() as { status: string }).status).toBe("expired");
    const row = database.query<{ status: string }, [string]>(
      "SELECT status FROM verification_challenges WHERE id = ?"
    ).get(challenge.challengeId);
    expect(row?.status).toBe("expired");
  });

  test("limits challenge creation and reports the actual retry time", async () => {
    const device = await registerDevice();
    const create = () => request("/api/verify/challenge", {
      method: "POST",
      headers: { ...authHeaders(device), "content-type": "application/json" },
      body: JSON.stringify({ gamertag: "PlayerOne" })
    });
    expect((await create()).status).toBe(201);
    expect((await create()).status).toBe(201);
    expect((await create()).status).toBe(201);

    clockNow += 2 * 60 * 1000;
    const limited = await create();
    expect(limited.status).toBe(429);
    expect((await limited.json() as { retryAfterSeconds: number }).retryAfterSeconds).toBe(480);

    clockNow += 8 * 60 * 1000 + 1;
    expect((await create()).status).toBe(201);
  });
});

describe("A1 database migration", () => {
  test("adds A2 columns without deleting existing device rows", () => {
    const legacy = new Database(":memory:");
    legacy.exec(`
      CREATE TABLE devices (
        id TEXT PRIMARY KEY,
        gamertag TEXT NOT NULL,
        fcm_token_hash TEXT UNIQUE,
        created_at TEXT NOT NULL,
        last_seen_at TEXT
      );
      INSERT INTO devices (id, gamertag, created_at)
      VALUES ('legacy-device', 'OldPlayer', '2026-01-01T00:00:00.000Z');
    `);
    initializeDatabase(legacy);
    const row = legacy.query<{ id: string; gamertag: string; status: string; device_token_hash: string | null }, []>(
      "SELECT id, gamertag, status, device_token_hash FROM devices WHERE id = 'legacy-device'"
    ).get();
    expect(row).toEqual({
      id: "legacy-device",
      gamertag: "OldPlayer",
      status: "active",
      device_token_hash: null
    });
    legacy.close();
  });

  test("migrates the earlier challenge placeholder table without losing its records", () => {
    const legacy = new Database(":memory:");
    legacy.exec(`
      CREATE TABLE servers (
        id TEXT PRIMARY KEY,
        external_key TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE devices (
        id TEXT PRIMARY KEY,
        gamertag TEXT NOT NULL,
        fcm_token_hash TEXT UNIQUE,
        created_at TEXT NOT NULL,
        last_seen_at TEXT
      );
      CREATE TABLE verification_challenges (
        id TEXT PRIMARY KEY,
        server_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        challenge_hash TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL CHECK (status IN ('pending', 'verified', 'expired', 'locked')),
        created_at TEXT NOT NULL
      );
      INSERT INTO servers VALUES ('server-1', 'server-key-1', 'Server', '2026-01-01T00:00:00.000Z');
      INSERT INTO devices (id, gamertag, created_at)
      VALUES ('device-1', 'PlayerOne', '2026-01-01T00:00:00.000Z');
      INSERT INTO verification_challenges
      VALUES ('challenge-1', 'server-1', 'device-1', 'old-hash', '2026-01-01T00:05:00.000Z', 8, 'verified', '2026-01-01T00:00:00.000Z');
    `);

    initializeDatabase(legacy);
    const migrated = legacy.query<{
      id: string; server_id: string; device_id: string; gamertag: string;
      code_hash: string; attempts: number; status: string; consumed_at: string | null;
    }, []>(`
      SELECT id, server_id, device_id, gamertag, code_hash, attempts, status, consumed_at
      FROM verification_challenges WHERE id = 'challenge-1'
    `).get();
    expect(migrated).toEqual({
      id: "challenge-1",
      server_id: "server-1",
      device_id: "device-1",
      gamertag: "PlayerOne",
      code_hash: "old-hash",
      attempts: 5,
      status: "consumed",
      consumed_at: null
    });
    legacy.close();
  });
});
