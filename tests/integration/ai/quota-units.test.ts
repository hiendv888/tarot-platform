// Implements: FR-READ-016, FR-READ-022 — quota AI có trọng số (review fix T-046, R6).
// Quota user (AI_MAX_REQUESTS_PER_USER) và trần ngày toàn hệ thống (AI_MAX_REQUESTS_PER_DAY) đếm tổng `quota_units`
// của `ai_requests` hôm nay: attempt luận giải spread 7–10 lá chiếm 2 lượt, spread 1–6 lá và follow-up 1 lượt.
// PostgreSQL thật, FakeProvider inject qua deps (không gọi LLM thật).
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { AppError } from "@/lib/http/errors";
import { startOfVietnamDay } from "@/modules/ai/cost-guard";
import { askFollowUp } from "@/modules/ai/follow-up-service";
import { interpretReading, type InterpretDeps } from "@/modules/ai/interpretation-service";
import { FakeProvider, type FakeStep } from "@/modules/ai/providers/fake-provider";
import { closeDb, resetDb, testDb } from "@/tests/helpers/db";
import {
  loggedEntries,
  noSleep,
  seedAiRequests,
  seedReading,
  seedUser,
  testAiConfig,
  testModelFor,
} from "@/tests/helpers/reading-fixtures";

const db = testDb();
const IP = "198.51.100.93";

const auto = () => FakeProvider.auto({ modelFor: testModelFor });
const slow = (n: number) =>
  FakeProvider.scripted(Array.from({ length: n }, (): FakeStep => ({ auto: true, delayMs: 200 })), { modelFor: testModelFor });

function depsWith(fake: FakeProvider, overrides: Partial<InterpretDeps> = {}): InterpretDeps {
  return { db, provider: () => fake, ai: testAiConfig(), sleep: noSleep, random: () => 0, ...overrides };
}

const interpret = (deps: InterpretDeps, readingId: string, userId: string) => interpretReading(deps, { readingId, userId, ip: IP });

const settle = <T>(p: Promise<T>) =>
  p.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );

async function appErrorOf(p: Promise<unknown>): Promise<AppError> {
  const err = await p.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  return err as AppError;
}

/** Tổng lượt quota hôm nay (giờ VN), theo user hoặc toàn hệ thống. */
async function unitsToday(client: PrismaClient, where: { userId?: string } = {}): Promise<number> {
  const agg = await client.aiRequest.aggregate({
    _sum: { quotaUnits: true },
    where: { ...where, createdAt: { gte: startOfVietnamDay(new Date()) } },
  });
  return agg._sum.quotaUnits ?? 0;
}

/** Một dòng ai_requests đã kết thúc hôm nay chiếm `quotaUnits` lượt (giả lập attempt Thập tự Celtic trước đó). */
async function seedWeightedRow(userId: string | null, quotaUnits: number): Promise<void> {
  await db.aiRequest.create({
    data: {
      userId,
      requestType: "initial_interpretation",
      attempt: 1,
      promptVersion: "interpretation-v4",
      model: "m-read",
      latencyMs: 10,
      status: "SUCCEEDED",
      quotaUnits,
    },
  });
}

beforeEach(async () => {
  await resetDb(db);
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await resetDb(db);
  await closeDb();
});

describe("weighted AI quota — user quota counts quota units (FR-READ-016)", () => {
  it("1 unit left: a 10-card Celtic Cross is refused 429 AI_QUOTA_EXCEEDED before the provider, leaves no row, reading stays PENDING", async () => {
    const user = await seedUser(db);
    await seedAiRequests(db, user.id, 29);
    const reading = await seedReading(db, user.id, { spread: "celtic_cross" });
    const fake = auto();

    const err = await appErrorOf(interpret(depsWith(fake), reading.id, user.id));

    expect(err.code).toBe("AI_QUOTA_EXCEEDED");
    expect(err.status).toBe(429);
    expect(err.details?.retryAfterSec).toBeGreaterThan(0);
    expect(fake.calls).toBe(0);
    expect(await db.aiRequest.count({ where: { readingId: reading.id } })).toBe(0);
    expect(await unitsToday(db, { userId: user.id })).toBe(29);
    expect(await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).toMatchObject({
      status: "PENDING",
      failureCount: 0,
      interpretStartedAt: null,
      lastErrorCode: null,
    });
  });

  it("1 unit left: a 3-card reading still goes through and its row takes 1 unit", async () => {
    const user = await seedUser(db);
    await seedAiRequests(db, user.id, 29);
    const reading = await seedReading(db, user.id, { spread: "three_cards" });
    const fake = auto();

    const res = await interpret(depsWith(fake), reading.id, user.id);

    expect(res.status).toBe("completed");
    expect(fake.calls).toBe(1);
    const row = await db.aiRequest.findFirstOrThrow({ where: { readingId: reading.id } });
    expect(row).toMatchObject({ status: "SUCCEEDED", quotaUnits: 1 });
    expect(await unitsToday(db, { userId: user.id })).toBe(30);
  });

  it("a completed 10-card Celtic Cross attempt records 2 quota units; a follow-up on it records 1", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id, { spread: "celtic_cross" });

    const res = await interpret(depsWith(auto()), reading.id, user.id);
    expect(res.status).toBe("completed");
    const initial = await db.aiRequest.findFirstOrThrow({ where: { readingId: reading.id, requestType: "initial_interpretation" } });
    expect(initial).toMatchObject({ status: "SUCCEEDED", attempt: 1, quotaUnits: 2 });

    await askFollowUp(depsWith(auto()), {
      readingId: reading.id,
      userId: user.id,
      ip: IP,
      question: "Tôi nên bắt đầu từ đâu?",
      idempotencyKey: "fu-weighted-1",
    });
    const followUp = await db.aiRequest.findFirstOrThrow({ where: { readingId: reading.id, requestType: "follow_up" } });
    expect(followUp).toMatchObject({ status: "SUCCEEDED", quotaUnits: 1 });
    expect(await unitsToday(db, { userId: user.id })).toBe(3);
  });

  it("rows written before quota_units existed count 1 each (column default) and a weighted row counts 2: 28 + 2 = 30 refuses even a 1-card reading", async () => {
    const user = await seedUser(db);
    await seedAiRequests(db, user.id, 28);
    await seedWeightedRow(user.id, 2);
    expect(await db.aiRequest.count({ where: { userId: user.id, quotaUnits: 1 } })).toBe(28);
    const reading = await seedReading(db, user.id, { spread: "one_card" });
    const fake = auto();

    const err = await appErrorOf(interpret(depsWith(fake), reading.id, user.id));

    expect(err.code).toBe("AI_QUOTA_EXCEEDED");
    expect(fake.calls).toBe(0);
    expect(await db.aiRequest.count({ where: { readingId: reading.id } })).toBe(0);
  });

  it("concurrency: 26 units used + 4 concurrent Celtic Crosses -> at most 2 provider calls, user total never exceeds 30, the rest 429 with readings untouched", async () => {
    const user = await seedUser(db);
    await seedAiRequests(db, user.id, 26);
    const readings = [];
    for (let i = 0; i < 4; i++) readings.push(await seedReading(db, user.id, { spread: "celtic_cross" }));
    const fake = slow(4);
    const deps = depsWith(fake);

    const outcomes = await Promise.all(readings.map((r) => settle(interpret(deps, r.id, user.id))));

    expect(fake.calls).toBeLessThanOrEqual(2);
    expect(outcomes.filter((o) => o.ok).length).toBe(fake.calls);
    expect(await unitsToday(db, { userId: user.id })).toBeLessThanOrEqual(30);
    expect(await unitsToday(db, { userId: user.id })).toBe(26 + 2 * fake.calls);
    for (const [i, o] of outcomes.entries()) {
      if (o.ok) {
        expect(o.value.status).toBe("completed");
        continue;
      }
      expect((o.error as AppError).code).toBe("AI_QUOTA_EXCEEDED");
      expect(await db.reading.findUniqueOrThrow({ where: { id: readings[i].id } })).toMatchObject({
        status: "PENDING",
        failureCount: 0,
        interpretStartedAt: null,
      });
    }
    expect(await db.aiRequest.count({ where: { status: "STARTED" } })).toBe(0);
  });
});

describe("weighted AI quota — system-wide daily cap counts quota units (FR-READ-016)", () => {
  it("cap 5 with 4 units used across users: a Celtic Cross (2) gets 503 with no row; a 3-card reading (1) fits; then the cap is reached; logs carry unit counts only", async () => {
    const someone = await seedUser(db);
    await seedWeightedRow(someone.id, 2);
    await seedAiRequests(db, someone.id, 1);
    await seedAiRequests(db, null, 1);
    const ai = testAiConfig({ maxRequestsPerDay: 5 });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const deepUser = await seedUser(db);
    const deep = await seedReading(db, deepUser.id, { spread: "celtic_cross" });
    const deepFake = auto();
    const capped = await appErrorOf(interpret(depsWith(deepFake, { ai }), deep.id, deepUser.id));
    expect(capped.code).toBe("AI_DAILY_CAP_REACHED");
    expect(capped.status).toBe(503);
    expect(deepFake.calls).toBe(0);
    expect(await db.aiRequest.count({ where: { readingId: deep.id } })).toBe(0);
    expect(await db.reading.findUniqueOrThrow({ where: { id: deep.id } })).toMatchObject({ status: "PENDING", failureCount: 0 });

    const quickUser = await seedUser(db);
    const quick = await seedReading(db, quickUser.id, { spread: "three_cards" });
    expect((await interpret(depsWith(auto(), { ai }), quick.id, quickUser.id)).status).toBe("completed");
    expect(await unitsToday(db)).toBe(5);

    const late = await seedReading(db, quickUser.id, { spread: "one_card" });
    const lateFake = auto();
    expect((await appErrorOf(interpret(depsWith(lateFake, { ai }), late.id, quickUser.id))).code).toBe("AI_DAILY_CAP_REACHED");
    expect(lateFake.calls).toBe(0);

    const capLogs = loggedEntries(warn).filter((e) => e.event === "ai.daily_cap_reached");
    expect(capLogs.map((e) => e.count)).toEqual([4, 5]);
    for (const e of capLogs) {
      expect(e).not.toHaveProperty("readingId");
      expect(e).not.toHaveProperty("userId");
    }
  });

  it("concurrency: cap 5 with 1 unit used, 4 users start a Celtic Cross at once -> at most 2 provider calls, system total never exceeds 5, the rest 503 with readings PENDING", async () => {
    const someone = await seedUser(db);
    await seedAiRequests(db, someone.id, 1);
    const jobs = [];
    for (let i = 0; i < 4; i++) {
      const u = await seedUser(db);
      jobs.push({ userId: u.id, reading: await seedReading(db, u.id, { spread: "celtic_cross" }) });
    }
    const fake = slow(4);
    const deps = depsWith(fake, { ai: testAiConfig({ maxRequestsPerDay: 5 }) });

    const outcomes = await Promise.all(jobs.map((j) => settle(interpret(deps, j.reading.id, j.userId))));

    expect(fake.calls).toBeLessThanOrEqual(2);
    expect(outcomes.filter((o) => o.ok).length).toBe(fake.calls);
    expect(await unitsToday(db)).toBeLessThanOrEqual(5);
    expect(await unitsToday(db)).toBe(1 + 2 * fake.calls);
    for (const [i, o] of outcomes.entries()) {
      if (o.ok) continue;
      expect((o.error as AppError).code).toBe("AI_DAILY_CAP_REACHED");
      expect((await db.reading.findUniqueOrThrow({ where: { id: jobs[i].reading.id } })).status).toBe("PENDING");
    }
    expect(await db.aiRequest.count({ where: { status: "STARTED" } })).toBe(0);
  });
});

describe("ai_requests.quota_units — schema guard (migration 20261223130000_ai_quota_units)", () => {
  it("CHECK keeps quota_units within 1..4", async () => {
    await seedWeightedRow(null, 4);
    for (const bad of [0, 5]) {
      await expect(seedWeightedRow(null, bad), String(bad)).rejects.toThrow();
    }
  });

  it("grants no column privilege on quota_units to the Supabase API roles", async () => {
    const leaks = await db.$queryRaw<{ rolname: string }[]>`
      SELECT rolname FROM pg_roles
      WHERE rolname IN ('anon', 'authenticated')
        AND (has_column_privilege(rolname, 'public.ai_requests', 'quota_units', 'SELECT')
          OR has_column_privilege(rolname, 'public.ai_requests', 'quota_units', 'UPDATE'))`;
    expect(leaks).toEqual([]);
  });
});
