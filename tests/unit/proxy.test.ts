// Implements: FR-ADM-001, FR-ADM-004
import { NextRequest } from "next/server";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config, proxy } from "@/proxy";

const USER = "ops-admin";
const PASS = "proxy-test-password-42";
const ENV_KEYS = ["ADMIN_USERNAME", "ADMIN_PASSWORD"] as const;
const saved: Record<string, string | undefined> = {};

const basic = (user: string, pass: string) => `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;
const request = (path: string, authorization?: string) =>
  new NextRequest(`https://tarot.example${path}`, {
    headers: { "x-forwarded-for": "203.0.113.77, 10.0.0.1", ...(authorization ? { authorization } : {}) },
  });

/** Gom mọi dòng log JSON (info/warn/error) mà proxy ghi ra console. */
function captureLogs() {
  const lines: string[] = [];
  for (const level of ["log", "warn", "error"] as const) {
    vi.spyOn(console, level).mockImplementation((line: unknown) => {
      lines.push(String(line));
    });
  }
  return {
    lines,
    entries: () => lines.map((l) => JSON.parse(l) as Record<string, unknown>),
  };
}

beforeEach(() => {
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  process.env.ADMIN_USERNAME = USER;
  process.env.ADMIN_PASSWORD = PASS;
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  vi.restoreAllMocks();
});

describe("admin proxy (FR-ADM-001, FR-ADM-004)", () => {
  it("returns 404 when ADMIN_USERNAME/ADMIN_PASSWORD are not configured", async () => {
    delete process.env.ADMIN_USERNAME;
    delete process.env.ADMIN_PASSWORD;
    const logs = captureLogs();
    const res = await proxy(request("/admin", basic(USER, PASS)));
    expect(res.status).toBe(404);
    expect(res.headers.get("www-authenticate")).toBeNull();
    expect(logs.entries()).toEqual([expect.objectContaining({ event: "admin.access", result: "disabled" })]);
  });

  it("returns 401 with a Basic challenge when the credentials are missing or wrong", async () => {
    const logs = captureLogs();
    for (const res of [await proxy(request("/admin")), await proxy(request("/admin", basic(USER, "nope-wrong-pass")))]) {
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toBe('Basic realm="tarot-admin", charset="UTF-8"');
      expect(res.headers.get("cache-control")).toContain("no-store");
    }
    const entries = logs.entries();
    expect(entries).toHaveLength(2);
    for (const e of entries) expect(e).toMatchObject({ event: "admin.access", result: "denied", ipPrefix: "203.0.113.0/24" });
    expect(logs.lines.join("\n")).not.toContain("nope-wrong-pass");
    expect(logs.lines.join("\n")).not.toContain(USER);
  });

  it("answers the admin API with the JSON error envelope on 401", async () => {
    captureLogs();
    const res = await proxy(request("/api/v1/admin/metrics?range=7d"));
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toBe('Basic realm="tarot-admin", charset="UTF-8"');
    expect(await res.json()).toMatchObject({ error: { code: "UNAUTHORIZED" } });
  });

  it("lets the request through with the right credentials and logs result=ok without credentials", async () => {
    const logs = captureLogs();
    const res = await proxy(request("/admin?range=24h", basic(USER, PASS)));
    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(logs.entries()).toEqual([
      expect.objectContaining({ event: "admin.access", result: "ok", ipPrefix: "203.0.113.0/24" }),
    ]);
    const all = logs.lines.join("\n");
    expect(all).not.toContain(PASS);
    expect(all).not.toContain(Buffer.from(`${USER}:${PASS}`).toString("base64"));
  });

  it("only runs on /admin and /api/v1/admin/*", () => {
    expect(config.matcher).toEqual(["/admin/:path*", "/admin", "/api/v1/admin/:path*"]);
    const matches = (url: string) => unstable_doesMiddlewareMatch({ config, url });
    expect(matches("/admin")).toBe(true);
    expect(matches("/admin/anything")).toBe(true);
    expect(matches("/api/v1/admin/metrics")).toBe(true);
    expect(matches("/")).toBe(false);
    expect(matches("/administrator")).toBe(false);
    expect(matches("/api/v1/session")).toBe(false);
    expect(matches("/reading/new")).toBe(false);
  });
});
