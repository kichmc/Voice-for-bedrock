import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { Database } from "bun:sqlite";

const databasePath = process.env.DATABASE_PATH || "./data/voice-for-bedrock.sqlite";
mkdirSync(dirname(databasePath), { recursive: true });

export function initializeDatabase(database: Database): void {
  database.exec("PRAGMA journal_mode = WAL;");
  database.exec("PRAGMA foreign_keys = ON;");
  database.exec("PRAGMA busy_timeout = 5000;");

  database.exec(`
    CREATE TABLE IF NOT EXISTS servers (
      id TEXT PRIMARY KEY,
      external_key TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY,
      server_id TEXT NOT NULL UNIQUE REFERENCES servers(id) ON DELETE CASCADE,
      room_code TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      gamertag TEXT NOT NULL,
      fcm_token_hash TEXT UNIQUE,
      device_token_hash TEXT UNIQUE,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
      created_at TEXT NOT NULL,
      last_seen_at TEXT
    );

    CREATE TABLE IF NOT EXISTS room_members (
      room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (room_id, device_id)
    );

    CREATE TABLE IF NOT EXISTS verification_challenges (
      id TEXT PRIMARY KEY,
      server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      challenge_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK (status IN ('pending', 'verified', 'expired', 'locked')),
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_challenges_server_device
      ON verification_challenges(server_id, device_id, status);
  `);

  // Upgrade the A1 schema in place. Existing rows are retained.
  const columns = database.query("PRAGMA table_info(devices)").all() as Array<{ name: string }>;
  const names = new Set(columns.map((column) => column.name));

  if (!names.has("device_token_hash")) {
    database.exec("ALTER TABLE devices ADD COLUMN device_token_hash TEXT");
  }
  if (!names.has("status")) {
    database.exec("ALTER TABLE devices ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked'))");
  }
  database.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_devices_token_hash ON devices(device_token_hash)");
}

export const db = new Database(databasePath, { create: true });
initializeDatabase(db);

export function closeDatabase(): void {
  db.close();
}
