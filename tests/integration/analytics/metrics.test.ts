// Implements: FR-ADM-002, FR-ADM-003, FR-ADM-005, FR-ANA-002
// Metric admin trên PostgreSQL thật: aggregate SQL, percentile_cont, cửa sổ thời gian, chi phí theo model, đánh giá luận giải.
import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { getMetrics } from "@/modules/analytics/metrics";
import { closeDb, resetDb, testDb, TEST_DATABASE_URL } from "@/tests/helpers/db";

const db = testDb();
const NOW = new Date("2026-12-20T12:00:00.000Z");
const HOUR = 3_600_000;
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const SECRET_QUESTION = "Câu hỏi riêng tư của người dùng về người yêu cũ?";
const PRICING = { "model-priced": { input: 1, output: 4, cached: 0.5 } };

type AiRow = {
  requestType?: "initial_interpretation" | "follow_up";
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  cachedTokens?: number;
  latencyMs: number;
  status?: "STARTED" | "SUCCEEDED" | "FAILED";
  createdAt: Date;
};

async function seedUser(): Promise<string> {
  return (await db.user.create({ data: {} })).id;
}

async function seedReading(userId: string, status: "PENDING" | "COMPLETED" | "FAILED" | "BLOCKED_SAFETY", createdAt: Date) {
  return db.reading.create({
    data: {
      userId,
      question: SECRET_QUESTION,
      topic: "love",
      spreadType: "one_card",
      spreadVersion: 1,
      contentVersion: "test",
      status,
      interpretation: status === "COMPLETED" ? { summary: "Nội dung luận giải bí mật" } : undefined,
      createdAt,
    },
  });
}

async function seedAi(userId: string, rows: AiRow[]) {
  await db.aiRequest.createMany({
    data: rows.map((r, i) => ({
      userId,
      requestType: r.requestType ?? "initial_interpretation",
      attempt: 1,
      promptVersion: "interpretation@1",
      model: r.model ?? "model-priced",
      inputTokens: r.inputTokens ?? 0,
      outputTokens: r.outputTokens ?? 0,
      cachedTokens: r.cachedTokens ?? 0,
      latencyMs: r.latencyMs,
      status: r.status ?? "SUCCEEDED",
      errorCode: r.status === "FAILED" ? "AI_TIMEOUT" : null,
      idempotencyKey: `seed-${i}-${r.createdAt.getTime()}`,
      createdAt: r.createdAt,
    })),
  });
}

/**
 * Trong 24h: 3 SUCCEEDED + 1 FAILED (latency 100/200/300/400). Thêm 1 request 2 ngày trước và 1 request
 * 10 ngày trước để kiểm cửa sổ 7d/30d. Reading: 5 trong 24h, 1 cách 3 ngày, 1 cách 10 ngày.
 */
async function seedScenario() {
  const userId = await seedUser();
  for (const status of ["COMPLETED", "COMPLETED", "FAILED", "BLOCKED_SAFETY", "PENDING"] as const) {
    await seedReading(userId, status, ago(HOUR));
  }
  await seedReading(userId, "COMPLETED", ago(72 * HOUR));
  await seedReading(userId, "COMPLETED", ago(240 * HOUR));
  await seedAi(userId, [
    { inputTokens: 1000, outputTokens: 500, cachedTokens: 200, latencyMs: 100, createdAt: ago(1 * HOUR) },
    { inputTokens: 3000, outputTokens: 700, latencyMs: 200, createdAt: ago(2 * HOUR) },
    { requestType: "follow_up", model: "model-unpriced", inputTokens: 400, outputTokens: 100, latencyMs: 300, createdAt: ago(3 * HOUR) },
    { status: "FAILED", latencyMs: 400, createdAt: ago(4 * HOUR) },
    { inputTokens: 10, outputTokens: 10, latencyMs: 5000, createdAt: ago(48 * HOUR) },
    { inputTokens: 20, outputTokens: 20, latencyMs: 9000, createdAt: ago(240 * HOUR) },
  ]);
  return userId;
}

beforeEach(async () => {
  await resetDb(db);
});
afterAll(async () => {
  await resetDb(db);
  await closeDb();
});

describe("metrics (FR-ADM-002)", () => {
  it("3 SUCCEEDED + 1 FAILED gives error rate 0.25 and counts by type", async () => {
    await seedScenario();
    const m = await getMetrics(db, "24h", PRICING, NOW);
    expect(m.range).toBe("24h");
    expect(m.aiRequests).toEqual({
      total: 4,
      succeeded: 3,
      failed: 1,
      inFlight: 0,
      errorRate: 0.25,
      byType: { initial_interpretation: 3, follow_up: 1 },
    });
  });

  it("STARTED rows (in flight or orphaned by a crash) count as inFlight only: not succeeded/failed, not in latency or error rate", async () => {
    const userId = await seedScenario();
    await seedAi(userId, [
      { status: "STARTED", latencyMs: 0, createdAt: ago(30 * 60_000) },
      { status: "STARTED", requestType: "follow_up", latencyMs: 0, createdAt: ago(10 * 60_000) },
    ]);
    const m = await getMetrics(db, "24h", PRICING, NOW);
    expect(m.aiRequests).toEqual({
      total: 6,
      succeeded: 3,
      failed: 1,
      inFlight: 2,
      errorRate: 0.25,
      byType: { initial_interpretation: 4, follow_up: 2 },
    });
    // latency của 4 request đã kết thúc (100/200/300/400) — hai dòng STARTED latency 0 không kéo trung bình xuống
    expect(m.latencyMs.avg).toBeCloseTo(250, 6);
    expect(m.latencyMs.p95).toBeCloseTo(385, 6);
    // token 0 của dòng STARTED không đổi tổng
    expect(m.tokens).toEqual({ input: 4400, output: 1300, cached: 200, avgPerCompletedReading: 2600 });
  });

  it("computes latency avg and p95 with percentile_cont on known latencies", async () => {
    await seedScenario();
    const m = await getMetrics(db, "24h", PRICING, NOW);
    expect(m.latencyMs.avg).toBeCloseTo(250, 6);
    // percentile_cont(0.95) trên [100, 200, 300, 400]: 300 + 0.85 × 100 = 385
    expect(m.latencyMs.p95).toBeCloseTo(385, 6);
  });

  it("p95 interpolates over 1..100 ms as 95.05", async () => {
    const userId = await seedUser();
    await seedAi(
      userId,
      Array.from({ length: 100 }, (_, i) => ({ latencyMs: i + 1, createdAt: ago((i + 1) * 60_000) })),
    );
    const m = await getMetrics(db, "24h", PRICING, NOW);
    expect(m.latencyMs.p95).toBeCloseTo(95.05, 6);
    expect(m.latencyMs.avg).toBeCloseTo(50.5, 6);
  });

  it("sums tokens and averages tokens over successfully interpreted readings", async () => {
    await seedScenario();
    const m = await getMetrics(db, "24h", PRICING, NOW);
    expect(m.tokens).toEqual({ input: 4400, output: 1300, cached: 200, avgPerCompletedReading: 2600 });
  });

  it("counts readings by status inside the window", async () => {
    await seedScenario();
    const m = await getMetrics(db, "24h", PRICING, NOW);
    expect(m.readings).toEqual({ total: 5, completed: 2, failed: 1, blocked: 1 });
  });

  it("excludes rows older than the range window", async () => {
    await seedScenario();
    const [d1, d7, d30] = await Promise.all([
      getMetrics(db, "24h", PRICING, NOW),
      getMetrics(db, "7d", PRICING, NOW),
      getMetrics(db, "30d", PRICING, NOW),
    ]);
    expect([d1.aiRequests.total, d7.aiRequests.total, d30.aiRequests.total]).toEqual([4, 5, 6]);
    expect([d1.readings.total, d7.readings.total, d30.readings.total]).toEqual([5, 6, 7]);
    expect(d7.latencyMs.p95).toBeGreaterThan(d1.latencyMs.p95 ?? 0);
  });

  it("returns empty-but-valid metrics when there is no data", async () => {
    const m = await getMetrics(db, "7d", PRICING, NOW);
    expect(m.readings).toEqual({ total: 0, completed: 0, failed: 0, blocked: 0 });
    expect(m.aiRequests).toMatchObject({ total: 0, inFlight: 0, errorRate: null });
    expect(m.tokens).toEqual({ input: 0, output: 0, cached: 0, avgPerCompletedReading: null });
    expect(m.latencyMs).toEqual({ avg: null, p95: null });
    expect(m.cost).toEqual({ estimatedUsd: 0, unpricedRequests: 0, byModel: [] });
  });
});

describe("metrics cost by model (FR-ANA-002)", () => {
  it("prices each model from the map and counts unpriced requests", async () => {
    await seedScenario();
    const m = await getMetrics(db, "24h", PRICING, NOW);
    // model-priced: input 4000 (cached 200), output 1200 → (3800 × 1 + 200 × 0.5 + 1200 × 4) / 1e6
    expect(m.cost.estimatedUsd).toBeCloseTo(0.0087, 10);
    expect(m.cost.unpricedRequests).toBe(1);
    expect(m.cost.byModel).toEqual([
      { model: "model-priced", requests: 3, inputTokens: 4000, outputTokens: 1200, cachedTokens: 200, estimatedUsd: expect.closeTo(0.0087, 10) },
      { model: "model-unpriced", requests: 1, inputTokens: 400, outputTokens: 100, cachedTokens: 0, estimatedUsd: null },
    ]);
  });
});

/** Đánh giá của một reading COMPLETED mới; `updatedAt` quyết định có nằm trong cửa sổ hay không. */
async function seedFeedback(userId: string, rows: { rating: 1 | -1; promptVersion: string; model: string; updatedAt: Date }[]) {
  for (const row of rows) {
    const reading = await seedReading(userId, "COMPLETED", row.updatedAt);
    await db.readingFeedback.create({
      data: { readingId: reading.id, userId, rating: row.rating, promptVersion: row.promptVersion, model: row.model, createdAt: row.updatedAt },
    });
    // @updatedAt luôn ghi thời điểm hiện tại khi tạo — đặt lại bằng raw SQL để dựng dữ liệu theo cửa sổ thời gian.
    await db.$executeRaw`UPDATE reading_feedback SET updated_at = ${row.updatedAt} WHERE reading_id = ${reading.id}::uuid`;
  }
}

describe("feedback metrics (FR-ADM-005)", () => {
  it("counts 👍/👎 and the helpful rate per prompt_version + model, filtered by updated_at inside the range", async () => {
    const userId = await seedUser();
    await seedFeedback(userId, [
      { rating: 1, promptVersion: "interpretation-v2", model: "m-a", updatedAt: ago(1 * HOUR) },
      { rating: 1, promptVersion: "interpretation-v2", model: "m-a", updatedAt: ago(2 * HOUR) },
      { rating: -1, promptVersion: "interpretation-v2", model: "m-a", updatedAt: ago(3 * HOUR) },
      { rating: -1, promptVersion: "interpretation-v3", model: "m-a", updatedAt: ago(4 * HOUR) },
      { rating: 1, promptVersion: "interpretation-v3", model: "m-b", updatedAt: ago(5 * HOUR) },
      // Ngoài 24h, trong 7d.
      { rating: -1, promptVersion: "interpretation-v3", model: "m-b", updatedAt: ago(48 * HOUR) },
      // Ngoài 7d, trong 30d.
      { rating: 1, promptVersion: "interpretation-v1", model: "m-a", updatedAt: ago(240 * HOUR) },
    ]);

    const d1 = await getMetrics(db, "24h", PRICING, NOW);
    expect(d1.feedback).toEqual({
      up: 3,
      down: 2,
      helpfulRate: 0.6,
      byVersion: [
        { promptVersion: "interpretation-v2", model: "m-a", up: 2, down: 1, helpfulRate: 2 / 3 },
        { promptVersion: "interpretation-v3", model: "m-a", up: 0, down: 1, helpfulRate: 0 },
        { promptVersion: "interpretation-v3", model: "m-b", up: 1, down: 0, helpfulRate: 1 },
      ],
    });

    const [d7, d30] = await Promise.all([getMetrics(db, "7d", PRICING, NOW), getMetrics(db, "30d", PRICING, NOW)]);
    expect([d7.feedback.up, d7.feedback.down]).toEqual([3, 3]);
    expect(d7.feedback.byVersion.find((r) => r.model === "m-b")).toMatchObject({ up: 1, down: 1, helpfulRate: 0.5 });
    expect([d30.feedback.up, d30.feedback.down]).toEqual([4, 3]);
    expect(d30.feedback.byVersion[0]).toMatchObject({ promptVersion: "interpretation-v1", model: "m-a", up: 1, down: 0 });
  });

  it("uses updated_at: a rating changed recently counts in the current window with its latest value", async () => {
    const userId = await seedUser();
    await seedFeedback(userId, [{ rating: 1, promptVersion: "interpretation-v2", model: "m-a", updatedAt: ago(240 * HOUR) }]);
    expect((await getMetrics(db, "24h", PRICING, NOW)).feedback.byVersion).toEqual([]);
    await db.$executeRaw`UPDATE reading_feedback SET rating = -1, updated_at = ${ago(HOUR)}`;
    expect((await getMetrics(db, "24h", PRICING, NOW)).feedback).toMatchObject({ up: 0, down: 1, helpfulRate: 0 });
  });

  it("is empty with a null helpful rate when there is no feedback", async () => {
    const m = await getMetrics(db, "7d", PRICING, NOW);
    expect(m.feedback).toEqual({ up: 0, down: 0, helpfulRate: null, byVersion: [] });
  });
});

describe("metrics privacy (FR-ADM-003)", () => {
  it("never reads question, interpretation or conversation content and exposes no user id", async () => {
    const userId = await seedScenario();
    await seedFeedback(userId, [{ rating: 1, promptVersion: "interpretation-v2", model: "m-a", updatedAt: ago(HOUR) }]);
    const sql: string[] = [];
    const spy = new PrismaClient({
      adapter: new PrismaPg({ connectionString: TEST_DATABASE_URL }),
      log: [{ emit: "event", level: "query" }],
    });
    spy.$on("query", (e) => sql.push(e.query));
    try {
      const m = await getMetrics(spy, "30d", PRICING, NOW);
      const json = JSON.stringify(m);
      expect(json).not.toContain(SECRET_QUESTION);
      expect(json).not.toContain("Nội dung luận giải bí mật");
      expect(json).not.toContain(userId);
    } finally {
      await spy.$disconnect();
    }
    expect(sql.length).toBeGreaterThan(0);
    const all = sql.join("\n");
    expect(all).not.toMatch(/\bquestion\b/i);
    // 'initial_interpretation' (giá trị enum) hợp lệ; cột readings.interpretation thì không.
    expect(all).not.toMatch(/(^|[^_a-z])interpretation\b/im);
    expect(all).not.toContain("conversation_messages");
    expect(all).not.toMatch(/\buser_id\b/);
  });
});
