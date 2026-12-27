import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function normalizeGamertag(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.normalize("NFC").trim();
  const length = [...normalized].length;
  if (length < 1 || length > 16) return null;
  if (/[\\u0000-\\u001f\\u007f]/u.test(normalized)) return null;
  return normalized;
}

export function createDeviceToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashDeviceToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function tokenMatchesHash(token: string, storedHash: string): boolean {
  if (!/^[a-f0-9]{64}$/u.test(storedHash)) return false;
  const supplied = Buffer.from(hashDeviceToken(token), "hex");
  const expected = Buffer.from(storedHash, "hex");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}
