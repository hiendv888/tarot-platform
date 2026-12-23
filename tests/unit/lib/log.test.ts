// Implements: FR-SEC-006
import { afterEach, describe, expect, it, vi } from "vitest";
import { log } from "@/lib/log";

afterEach(() => vi.restoreAllMocks());

describe("log", () => {
  it("writes one JSON line with event and allowed fields", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    log.info("reading.created", { readingId: "r1", status: "PENDING", length: 42 });
    expect(spy).toHaveBeenCalledTimes(1);
    const entry = JSON.parse(String(spy.mock.calls[0][0]));
    expect(entry).toMatchObject({ level: "info", event: "reading.created", readingId: "r1", status: "PENDING", length: 42 });
    expect(typeof entry.ts).toBe("string");
  });

  it("drops fields outside the allowlist (question, token, cookie)", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    log.info("x", { readingId: "r1", ...({ question: "toi yeu ai", token: "abc", cookie: "c" } as object) });
    const line = String(spy.mock.calls[0][0]);
    expect(line).not.toContain("toi yeu ai");
    expect(line).not.toContain("abc");
    expect(line).not.toContain('"cookie"');
  });

  it("routes errors to console.error", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    log.error("api.error", { errorCode: "INTERNAL_ERROR" });
    expect(JSON.parse(String(spy.mock.calls[0][0])).level).toBe("error");
  });
});
