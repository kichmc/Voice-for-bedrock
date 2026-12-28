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

  // A3a challenge schema. Migrate the earlier unused placeholder table in place.
  const challengeTable = database.query<{ name: string }, []>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'verification_challenges'"
  ).get();

  const createChallengeTable = () => database.exec(
    "CREATE TABLE verification_challenges (" +
    "id TEXT PRIMARY KEY, " +
    "server_id TEXT REFERENCES servers(id) ON DELETE CASCADE, " +
    "device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE, " +
    "gamertag TEXT NOT NULL, " +
    "code_hash TEXT NOT NULL, " +
    "expires_at TEXT NOT NULL, " +
    "attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5), " +
    "status TEXT NOT NULL CHECK (status IN ('pending', 'expired', 'consumed', 'locked')), " +
    "consumed_at TEXT, " +
    "created_at TEXT NOT NULL)"
  );

  if (!challengeTable) {
    createChallengeTable();
  } else {
    const challengeColumns = database.query("PRAGMA table_info(verification_challenges)").all() as Array<{ name: string }>;
    const challengeNames = new Set(challengeColumns.map((column) => column.name));
    if (!challengeNames.has("gamertag") || !challengeNames.has("code_hash") || !challengeNames.has("consumed_at")) {
      database.exec("ALTER TABLE verification_challenges RENAME TO verification_challenges_legacy");
      createChallengeTable();
      const legacyColumns = database.query("PRAGMA table_info(verification_challenges_legacy)").all() as Array<{ name: string }>;
      const legacyNames = new Set(legacyColumns.map((column) => column.name));
      if (legacyNames.has("challenge_hash") && legacyNames.has("device_id")) {
        const serverId = legacyNames.has("server_id") ? "c.server_id" : "NULL";
        const attempts = legacyNames.has("attempts") ? "MIN(MAX(c.attempts, 0), 5)" : "0";
        const consumedAt = legacyNames.has("consumed_at") ? "c.consumed_at" : "NULL";
        database.exec(
          "INSERT INTO verification_challenges " +
          "(id, server_id, device_id, gamertag, code_hash, expires_at, attempts, status, consumed_at, created_at) " +
          "SELECT c.id, " + serverId + ", c.device_id, d.gamertag, c.challenge_hash, c.expires_at, " +
          attempts + ", CASE WHEN c.status = 'verified' THEN 'consumed' " +
          "WHEN c.status IN ('expired', 'locked') THEN c.status ELSE 'pending' END, " +
          consumedAt + ", c.created_at " +
          "FROM verification_challenges_legacy c JOIN devices d ON d.id = c.device_id"
        );
      }
      database.exec("DROP TABLE verification_challenges_legacy");
    }
  }

  database.exec("CREATE INDEX IF NOT EXISTS idx_challenges_device_status ON verification_challenges(device_id, status, created_at)");
  database.exec("CREATE INDEX IF NOT EXISTS idx_challenges_server_device ON verification_challenges(server_id, device_id, status)");
}

export const db = new Database(databasePath, { create: true });
initializeDatabase(db);

export function closeDatabase(): void {
  db.close();
}
