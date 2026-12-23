// Implements: FR-SEC-001, FR-DRAW-006
import { describe, expect, it } from "vitest";
import { LIMITS, limitRule } from "@/modules/security/limits";
import { windowStartFor } from "@/modules/security/rate-limiter";

describe("rate limiter limits", () => {
  it("centralizes thresholds from FR-SEC-001 / FR-DRAW-006", () => {
    expect(LIMITS.session_create_ip).toMatchObject({ limit: 30, windowSec: 3600, by: "ip" });
    expect(LIMITS.reading_create_user).toMatchObject({ limit: 20, windowSec: 3600, by: "user" });
    expect(LIMITS.reading_create_ip).toMatchObject({ limit: 60, windowSec: 3600, by: "ip" });
    expect(LIMITS.ai_user).toMatchObject({ limit: 20, windowSec: 600, by: "user" });
    expect(LIMITS.ai_ip).toMatchObject({ limit: 60, windowSec: 600, by: "ip" });
  });

  it("builds IP keys from a 16-hex sha256 prefix, never the raw IP", () => {
    const rule = limitRule("session_create_ip", "203.0.113.7");
    expect(rule.key).toMatch(/^session:ip:[0-9a-f]{16}$/);
    expect(rule.key).not.toContain("203.0.113.7");
    expect(rule).toMatchObject({ limit: 30, windowSec: 3600 });
    expect(limitRule("session_create_ip", "203.0.113.7").key).toBe(rule.key);
    expect(limitRule("session_create_ip", "203.0.113.8").key).not.toBe(rule.key);
  });

  it("builds user keys per scope so reading and ai counters never share a row", () => {
    const id = "6f1c1d2e-0000-4000-8000-000000000001";
    expect(limitRule("reading_create_user", id).key).toBe(`reading:user:${id}`);
    expect(limitRule("ai_user", id).key).toBe(`ai:user:${id}`);
    expect(limitRule("reading_create_ip", "10.0.0.1").key).not.toBe(limitRule("ai_ip", "10.0.0.1").key);
  });

  it("aligns fixed windows to multiples of windowSec", () => {
    expect(windowStartFor(new Date("2026-12-23T10:59:59.999Z"), 3600).toISOString()).toBe("2026-12-23T10:00:00.000Z");
    expect(windowStartFor(new Date("2026-12-23T11:00:00.000Z"), 3600).toISOString()).toBe("2026-12-23T11:00:00.000Z");
    expect(windowStartFor(new Date("2026-12-23T10:17:00.000Z"), 600).toISOString()).toBe("2026-12-23T10:10:00.000Z");
  });
});
