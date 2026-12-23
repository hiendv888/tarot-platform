// Implements: FR-USER-001, FR-USER-003
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { generateToken, hashToken, isWellFormedToken, safeEqualHex } from "@/modules/user/session-token";

const SECRET = "unit-test-session-secret-0123456789abcdef";

describe("session token", () => {
  it("generates 256-bit tokens as 43-char base64url, different each time", () => {
    const a = generateToken();
    const b = generateToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(b).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    expect(Buffer.from(a, "base64url")).toHaveLength(32);
    expect(new Set(Array.from({ length: 200 }, generateToken)).size).toBe(200);
  });

  it("hashes with HMAC-SHA256 into 64 hex chars that differ from the token", () => {
    const token = generateToken();
    const hash = hashToken(token, SECRET);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toBe(token);
    expect(hash).not.toContain(token);
    expect(hashToken(token, SECRET)).toBe(hash);
  });

  it("depends on the secret, so a leaked DB alone cannot rebuild a cookie", () => {
    const token = generateToken();
    expect(hashToken(token, SECRET)).not.toBe(hashToken(token, `${SECRET}-other`));
    // Không phải SHA-256 thuần của token.
    expect(hashToken(token, SECRET)).not.toBe(createHash("sha256").update(token).digest("hex"));
  });

  it("recognizes only well-formed tokens", () => {
    expect(isWellFormedToken(generateToken())).toBe(true);
    for (const bad of ["", "short", "a".repeat(42), "a".repeat(44), `${"a".repeat(42)}=`, `${"a".repeat(42)}+`, undefined, null, 42]) {
      expect(isWellFormedToken(bad)).toBe(false);
    }
  });

  it("compares hex digests in constant time and rejects length mismatch", () => {
    const h = hashToken(generateToken(), SECRET);
    expect(safeEqualHex(h, h)).toBe(true);
    expect(safeEqualHex(h, h.replace(/.$/, h.endsWith("0") ? "1" : "0"))).toBe(false);
    expect(safeEqualHex(h, h.slice(0, 62))).toBe(false);
    expect(safeEqualHex(h, "zz".repeat(32))).toBe(false);
  });
});
