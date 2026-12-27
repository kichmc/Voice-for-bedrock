import { describe, expect, test } from "bun:test";
import {
  createDeviceToken,
  hashDeviceToken,
  normalizeGamertag,
  tokenMatchesHash
} from "../src/device-auth";

describe("device credential helpers", () => {
  test("creates high-entropy URL-safe credentials", () => {
    const first = createDeviceToken();
    const second = createDeviceToken();
    expect(first.length).toBeGreaterThanOrEqual(40);
    expect(first).not.toBe(second);
    expect(first).toMatch(/^[A-Za-z0-9_-]+$/u);
  });

  test("stores only a fixed-size SHA-256 hash and verifies the original token", () => {
    const token = createDeviceToken();
    const hash = hashDeviceToken(token);
    expect(hash).toMatch(/^[a-f0-9]{64}$/u);
    expect(tokenMatchesHash(token, hash)).toBe(true);
    expect(tokenMatchesHash("wrong-token", hash)).toBe(false);
    expect(tokenMatchesHash(token, "not-a-hash")).toBe(false);
  });

  test("normalizes and validates gamertags without treating them as verified identity", () => {
    expect(normalizeGamertag("  PlayerOne  ")).toBe("PlayerOne");
    expect(normalizeGamertag("")).toBeNull();
    expect(normalizeGamertag("12345678901234567")).toBeNull();
    expect(normalizeGamertag("bad\\nname")).toBeNull();
    expect(normalizeGamertag(42)).toBeNull();
  });
});
