// Implements: FR-USER-001, FR-USER-002, FR-USER-003, FR-USER-004, FR-USER-005, FR-SEC-001, FR-SEC-006, FR-OPS-002
import { afterAll, afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

vi.mock("next/headers", async () => (await import("@/tests/helpers/cookies")).nextHeadersMock);
vi.mock("@/lib/db", async () => ({ getDb: (await import("@/tests/helpers/db")).testDb }));

import { DELETE as deleteSession, POST as postSession } from "@/app/api/v1/session/route";
import { GET as getMe } from "@/app/api/v1/users/me/route";
import { resetConfigCache } from "@/lib/config";
import { ensureSessionFrom, SESSION_COOKIE } from "@/lib/http/session";
import { hashToken } from "@/modules/user/session-token";
import { createCookieJar, parseSetCookie } from "@/tests/helpers/cookies";
import { closeDb, resetDb, testDb, TEST_DATABASE_URL } from "@/tests/helpers/db";
import { callRoute } from "@/tests/helpers/route";

const db = testDb();
const SECRET = "route-test-session-secret-0123456789abcdef";
const ENV_KEYS = ["ANONYMOUS_SESSION_SECRET", "DATABASE_URL"] as const;
const savedEnv: Record<string, string | undefined> = {};

type MeBody = { user: { id: string; created_at: string; preferences: Record<string, unknown> } | null };

const createSession = (opts: { sid?: string; ip?: string; body?: unknown } = {}) =>
  callRoute(postSession, { method: "POST", path: "/api/v1/session", ...opts });
const me = (sid?: string, path = "/api/v1/users/me") => callRoute(getMe, { method: "GET", path, sid });

beforeEach(async () => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  process.env.ANONYMOUS_SESSION_SECRET = SECRET;
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  resetConfigCache();
  await resetDb(db);
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  resetConfigCache();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await closeDb();
});

describe("session routes", () => {
  it("POST /session without cookie creates 1 user + 1 session and sets an HttpOnly Lax cookie", async () => {
    const r = await createSession();
    expect(r.status).toBe(200);
    expect(SESSION_COOKIE).toBe("tarot_sid");
    const c = r.sessionCookie!;
    expect(c).toBeDefined();
    expect(c.value).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(c.attributes.httponly).toBe(true);
    expect(String(c.attributes.samesite).toLowerCase()).toBe("lax");
    expect(c.attributes.path).toBe("/");
    expect(c.attributes["max-age"]).toBe("31536000");
    expect(c.attributes.secure).toBeUndefined(); // NODE_ENV=test, không phải production

    expect(await db.user.count()).toBe(1);
    const sessions = await db.userSession.findMany();
    expect(sessions).toHaveLength(1);
    expect(sessions[0].tokenHash).not.toBe(c.value);
    expect(sessions[0].tokenHash).toBe(hashToken(c.value, SECRET));

    const body = (await r.json()) as MeBody;
    expect(body.user?.id).toBe(sessions[0].userId);
    expect(body.user?.preferences).toEqual({});
    expect(typeof body.user?.created_at).toBe("string");
    expect(r.text).not.toContain(c.value); // không trả token trong body (R10)
  });

  it("POST /session is idempotent: an existing valid session returns the same user and creates nothing", async () => {
    const first = await createSession();
    const sid = first.sessionCookie!.value;
    const second = await createSession({ sid });
    expect(second.status).toBe(200);
    expect(((await second.json()) as MeBody).user?.id).toBe(((await first.json()) as MeBody).user?.id);
    expect(second.sessionCookie).toBeUndefined();
    expect(await db.user.count()).toBe(1);
    expect(await db.userSession.count()).toBe(1);
  });

  it("POST /session with an invalid or revoked cookie creates a fresh user", async () => {
    const first = await createSession();
    const sid = first.sessionCookie!.value;
    await callRoute(deleteSession, { method: "DELETE", path: "/api/v1/session", sid });

    const again = await createSession({ sid });
    expect(again.sessionCookie?.value).toBeDefined();
    expect(again.sessionCookie?.value).not.toBe(sid);
    expect(await db.user.count()).toBe(2);

    const garbage = await createSession({ sid: "garbage" });
    expect(garbage.sessionCookie).toBeDefined();
    expect(await db.user.count()).toBe(3);
  });

  it("ignores user_id sent by the client (FR-USER-002)", async () => {
    const b = await createSession({ ip: "198.51.100.20" });
    const bId = ((await b.json()) as MeBody).user!.id;

    const a = await createSession({ body: { user_id: bId, userId: bId } });
    const aId = ((await a.json()) as MeBody).user!.id;
    expect(aId).not.toBe(bId);
    expect(await db.userSession.count({ where: { userId: bId } })).toBe(1);

    const aWithB = await createSession({ sid: a.sessionCookie!.value, body: { user_id: bId } });
    expect(((await aWithB.json()) as MeBody).user!.id).toBe(aId);

    const meWithQuery = await me(a.sessionCookie!.value, `/api/v1/users/me?user_id=${bId}`);
    expect(((await meWithQuery.json()) as MeBody).user!.id).toBe(aId);
  });

  it("GET /users/me without cookie returns {user:null} and never creates a user", async () => {
    const r = await me();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ user: null });
    expect(r.sessionCookie).toBeUndefined();
    expect(await db.user.count()).toBe(0);
    expect(await db.userSession.count()).toBe(0);
  });

  it("GET /users/me with an unknown token returns {user:null} without revealing why", async () => {
    const r = await me("A".repeat(43));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ user: null });
    expect(await db.user.count()).toBe(0);
  });

  it("GET /users/me with a valid session returns id, created_at, preferences and is not cacheable", async () => {
    const created = await createSession();
    const r = await me(created.sessionCookie!.value);
    const body = (await r.json()) as MeBody;
    const row = await db.user.findFirstOrThrow();
    expect(body).toEqual({ user: { id: row.id, created_at: row.createdAt.toISOString(), preferences: {} } });
    expect(r.res.headers.get("cache-control")).toContain("no-store");
  });

  it("DELETE /session revokes the session, clears the cookie and keeps readings", async () => {
    const created = await createSession();
    const sid = created.sessionCookie!.value;
    const userId = ((await created.json()) as MeBody).user!.id;
    await db.reading.create({
      data: { userId, question: "q?", topic: "general", spreadType: "one_card", spreadVersion: 1, contentVersion: "test" },
    });

    const r = await callRoute(deleteSession, { method: "DELETE", path: "/api/v1/session", sid });
    expect(r.status).toBe(204);
    expect(r.sessionCookie?.value).toBe("");
    expect(r.sessionCookie?.attributes["max-age"]).toBe("0");
    const session = await db.userSession.findFirstOrThrow();
    expect(session.revokedAt).not.toBeNull();

    expect(await (await me(sid)).json()).toEqual({ user: null });
    expect(await db.reading.count({ where: { userId } })).toBe(1);
  });

  it("DELETE /session without a session is a no-op 204 that still clears the cookie", async () => {
    const r = await callRoute(deleteSession, { method: "DELETE", path: "/api/v1/session" });
    expect(r.status).toBe(204);
    expect(r.sessionCookie?.attributes["max-age"]).toBe("0");
  });

  it("limits session creation to 30 per hour per IP with 429 + Retry-After", async () => {
    // Cố định đồng hồ giữa cửa sổ để test không phụ thuộc thời điểm chạy (ranh giới giờ).
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T10:20:00.000Z") });
    onTestFinished(() => void vi.useRealTimers());
    const ip = "203.0.113.50";
    for (let i = 0; i < 30; i++) expect((await createSession({ ip })).status).toBe(200);
    const blocked = await createSession({ ip });
    expect(blocked.status).toBe(429);
    expect(blocked.res.headers.get("retry-after")).toBe(String(40 * 60));
    expect(((await blocked.json()) as { error: { code: string } }).error.code).toBe("RATE_LIMITED");
    expect(blocked.sessionCookie).toBeUndefined();
    expect(await db.user.count()).toBe(30);
    // Rate limit key không chứa IP thô.
    const keys = (await db.rateLimitHit.findMany()).map((r) => r.key);
    expect(keys.some((k) => k.includes(ip))).toBe(false);
    // IP khác không bị ảnh hưởng.
    expect((await createSession({ ip: "203.0.113.51" })).status).toBe(200);
  });

  it("returns 503 and sets no cookie when ANONYMOUS_SESSION_SECRET is missing (FR-OPS-002)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    delete process.env.ANONYMOUS_SESSION_SECRET;
    resetConfigCache();
    const r = await createSession();
    expect(r.status).toBe(503);
    expect(r.setCookies).toEqual([]);
    expect(await db.user.count()).toBe(0);
  });

  it("rejects cross-site POST /session with 403 and no cookie", async () => {
    const r = await callRoute(postSession, { method: "POST", path: "/api/v1/session", headers: { origin: "https://evil.example" } });
    expect(r.status).toBe(403);
    expect(r.setCookies).toEqual([]);
    expect(await db.user.count()).toBe(0);
  });

  it("never logs the session token and records session.created / session.revoked", async () => {
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((l: unknown) => void lines.push(String(l)));
    const created = await createSession();
    const sid = created.sessionCookie!.value;
    await callRoute(deleteSession, { method: "DELETE", path: "/api/v1/session", sid });
    const events = lines.map((l) => JSON.parse(l).event);
    expect(events).toContain("session.created");
    expect(events).toContain("session.revoked");
    expect(lines.join("\n")).not.toContain(sid);
    expect(lines.join("\n")).not.toContain(hashToken(sid, SECRET));
  });

  it("marks the cookie Secure in production", async () => {
    const jar = createCookieJar();
    const result = await ensureSessionFrom({ jar, db, secret: SECRET, isProduction: true }, "192.0.2.1");
    expect(result.created).toBe(true);
    const c = parseSetCookie(jar.setCookieHeaders()[0]);
    expect(c.name).toBe("tarot_sid");
    expect(c.attributes.secure).toBe(true);
    expect(c.attributes.httponly).toBe(true);
    expect(String(c.attributes.samesite).toLowerCase()).toBe("lax");
    expect(c.attributes["max-age"]).toBe("31536000");
  });
});
