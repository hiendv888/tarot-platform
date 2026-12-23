// Implements: FR-SEC-001, FR-DRAW-006
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/lib/http/errors";
import { withApi } from "@/lib/http/handler";
import { enforce, hit } from "@/modules/security/rate-limiter";
import { closeDb, resetDb, testDb } from "@/tests/helpers/db";

const db = testDb();
const T0 = new Date("2026-12-23T10:00:00.000Z");
const at = (offsetSec: number) => new Date(T0.getTime() + offsetSec * 1000);
const noCleanup = () => 0.99;

beforeEach(async () => {
  await resetDb(db);
});
afterAll(async () => {
  await closeDb();
});

describe("rate limiter", () => {
  it("allows up to the limit then blocks with retryAfterSec > 0", async () => {
    const rule = { key: "test:user:a", limit: 3, windowSec: 3600, random: noCleanup };
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await hit(db, { ...rule, now: at(10 + i) }));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false]);
    expect(results.map((r) => r.remaining)).toEqual([2, 1, 0, 0]);
    expect(results[3].retryAfterSec).toBeGreaterThan(0);
    // Cửa sổ 1 giờ bắt đầu 10:00:00, lần thứ 4 lúc 10:00:13 → còn 3600 - 13 giây.
    expect(results[3].retryAfterSec).toBe(3600 - 13);
    expect(results[0].retryAfterSec).toBe(0);
  });

  it("opens again in the next fixed window", async () => {
    const rule = { key: "test:user:b", limit: 3, windowSec: 600, random: noCleanup };
    for (let i = 0; i < 3; i++) await hit(db, { ...rule, now: at(i) });
    expect((await hit(db, { ...rule, now: at(599) })).allowed).toBe(false);
    const next = await hit(db, { ...rule, now: at(600) });
    expect(next.allowed).toBe(true);
    expect(next.remaining).toBe(2);
  });

  it("keeps counters independent per key", async () => {
    const base = { limit: 1, windowSec: 3600, now: at(0), random: noCleanup };
    expect((await hit(db, { ...base, key: "test:ip:1" })).allowed).toBe(true);
    expect((await hit(db, { ...base, key: "test:ip:1" })).allowed).toBe(false);
    expect((await hit(db, { ...base, key: "test:ip:2" })).allowed).toBe(true);
  });

  it("is atomic: 10 concurrent hits with limit 5 → exactly 5 allowed", async () => {
    const rule = { key: "test:user:concurrent", limit: 5, windowSec: 3600, now: at(5), random: noCleanup };
    const results = await Promise.all(Array.from({ length: 10 }, () => hit(db, rule)));
    expect(results.filter((r) => r.allowed)).toHaveLength(5);
    const rows = await db.rateLimitHit.findMany({ where: { key: rule.key } });
    expect(rows).toHaveLength(1);
    expect(rows[0].count).toBe(10);
  });

  it("probabilistically deletes rows older than 24h when the injected random is below 1%", async () => {
    await db.rateLimitHit.create({ data: { key: "test:old", windowStart: at(-25 * 3600), count: 9 } });
    await db.rateLimitHit.create({ data: { key: "test:recent", windowStart: at(-3600), count: 1 } });

    await hit(db, { key: "test:user:c", limit: 5, windowSec: 3600, now: at(0), random: () => 0.5 });
    expect(await db.rateLimitHit.count({ where: { key: "test:old" } })).toBe(1);

    await hit(db, { key: "test:user:c", limit: 5, windowSec: 3600, now: at(0), random: () => 0.001 });
    expect(await db.rateLimitHit.count({ where: { key: "test:old" } })).toBe(0);
    expect(await db.rateLimitHit.count({ where: { key: "test:recent" } })).toBe(1);
    expect(await db.rateLimitHit.count({ where: { key: "test:user:c" } })).toBe(1);
  });

  it("enforce throws RATE_LIMITED with retryAfterSec once over the limit", async () => {
    const rule = { key: "test:user:d", limit: 1, windowSec: 60, now: at(30), random: noCleanup };
    await expect(enforce(db, rule)).resolves.toMatchObject({ allowed: true });
    const err = await enforce(db, rule).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe("RATE_LIMITED");
    expect((err as AppError).details?.retryAfterSec).toBe(30);
  });

  it("enforce inside withApi yields 429 with a Retry-After header and no side effect", async () => {
    let sideEffects = 0;
    const handler = withApi(async () => {
      await enforce(db, { key: "test:user:e", limit: 2, windowSec: 3600, now: at(100), random: noCleanup });
      sideEffects++;
      return Response.json({ ok: true });
    });
    const call = () => handler(new Request("https://tarot.example/api/v1/x"), { params: Promise.resolve({}) });
    expect((await call()).status).toBe(200);
    expect((await call()).status).toBe(200);
    const blocked = await call();
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe(String(3600 - 100));
    expect((await blocked.json()).error.code).toBe("RATE_LIMITED");
    expect(sideEffects).toBe(2);
  });
});
