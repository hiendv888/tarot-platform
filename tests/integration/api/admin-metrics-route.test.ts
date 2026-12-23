// Implements: FR-ADM-001, FR-ADM-002, FR-ADM-003, FR-ADM-005, FR-ANA-002
// GET /api/v1/admin/metrics kiểm lại Basic auth ở server (defense in depth — không chỉ dựa vào proxy).
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ getDb: (await import("@/tests/helpers/db")).testDb }));

import { GET } from "@/app/api/v1/admin/metrics/route";
import { resetConfigCache } from "@/lib/config";
import { closeDb, resetDb, testDb, TEST_DATABASE_URL } from "@/tests/helpers/db";
import { callRoute } from "@/tests/helpers/route";

const db = testDb();
const ADMIN_USER = "ops-admin";
const ADMIN_PASS = "route-test-admin-password-7";
const ENV_KEYS = ["ANONYMOUS_SESSION_SECRET", "DATABASE_URL", "ADMIN_USERNAME", "ADMIN_PASSWORD", "AI_PRICING_JSON"] as const;
const savedEnv: Record<string, string | undefined> = {};
const SECRET_QUESTION = "Câu hỏi riêng tư không được lộ ra admin?";

const basic = (user: string, pass: string) => `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;
const getMetrics = (path: string, authorization?: string) =>
  callRoute(GET, { method: "GET", path, headers: authorization ? { authorization } : {} });

type MetricsBody = {
  range: string;
  readings: { total: number };
  aiRequests: { total: number; errorRate: number | null };
  cost: { estimatedUsd: number | null; unpricedRequests: number };
};

async function seed() {
  const user = await db.user.create({ data: {} });
  await db.reading.create({
    data: { userId: user.id, question: SECRET_QUESTION, topic: "love", spreadType: "one_card", spreadVersion: 1, contentVersion: "test", status: "COMPLETED" },
  });
  const base = { userId: user.id, requestType: "initial_interpretation" as const, attempt: 1, promptVersion: "interpretation@1" };
  await db.aiRequest.createMany({
    data: [
      { ...base, model: "model-priced", inputTokens: 1_000_000, outputTokens: 0, cachedTokens: 0, latencyMs: 100, status: "SUCCEEDED" },
      { ...base, model: "model-priced", inputTokens: 0, outputTokens: 0, cachedTokens: 0, latencyMs: 200, status: "SUCCEEDED" },
      { ...base, model: "model-unpriced", inputTokens: 10, outputTokens: 10, cachedTokens: 0, latencyMs: 300, status: "SUCCEEDED" },
      { ...base, model: "model-priced", latencyMs: 400, status: "FAILED", errorCode: "AI_TIMEOUT" },
    ],
  });
  return user.id;
}

beforeEach(async () => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  process.env.ANONYMOUS_SESSION_SECRET = "admin-route-test-session-secret-0123456789";
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  process.env.ADMIN_USERNAME = ADMIN_USER;
  process.env.ADMIN_PASSWORD = ADMIN_PASS;
  process.env.AI_PRICING_JSON = JSON.stringify({ "model-priced": { input: 0.1, output: 0.4, cached: 0.025 } });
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
  await resetDb(db);
  await closeDb();
});

describe("admin metrics route (FR-ADM-001)", () => {
  it("rejects a request without credentials with 401 + WWW-Authenticate", async () => {
    await seed();
    const r = await getMetrics("/api/v1/admin/metrics");
    expect(r.status).toBe(401);
    expect(r.res.headers.get("www-authenticate")).toBe('Basic realm="tarot-admin", charset="UTF-8"');
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("UNAUTHORIZED");
    expect(r.text).not.toContain("aiRequests");
  });

  it("rejects wrong credentials with 401", async () => {
    await seed();
    for (const auth of [basic(ADMIN_USER, "wrong-password"), basic("intruder", ADMIN_PASS), "Bearer x"]) {
      const r = await getMetrics("/api/v1/admin/metrics?range=24h", auth);
      expect(r.status).toBe(401);
      expect(r.text).not.toContain("aiRequests");
    }
  });

  it("returns 404 when admin credentials are not configured", async () => {
    delete process.env.ADMIN_USERNAME;
    delete process.env.ADMIN_PASSWORD;
    resetConfigCache();
    const r = await getMetrics("/api/v1/admin/metrics", basic(ADMIN_USER, ADMIN_PASS));
    expect(r.status).toBe(404);
  });
});

describe("admin metrics route (FR-ADM-002, FR-ADM-003, FR-ANA-002)", () => {
  it("returns metrics JSON with no-store for the right credentials (default range 7d)", async () => {
    const userId = await seed();
    const r = await getMetrics("/api/v1/admin/metrics", basic(ADMIN_USER, ADMIN_PASS));
    expect(r.status).toBe(200);
    expect(r.res.headers.get("cache-control")).toContain("no-store");
    const body = (await r.json()) as MetricsBody;
    expect(body.range).toBe("7d");
    expect(body.readings.total).toBe(1);
    expect(body.aiRequests).toMatchObject({ total: 4, errorRate: 0.25 });
    // 1 000 000 input token (0 cached) giá input 0.1 → 0.10 USD; model-unpriced → 1 request chưa định giá
    expect(body.cost.estimatedUsd).toBeCloseTo(0.1, 10);
    expect(body.cost.unpricedRequests).toBe(1);
    expect(r.text).not.toContain(SECRET_QUESTION);
    expect(r.text).not.toContain(userId);
  });

  it("includes feedback counts per prompt_version + model without user ids (FR-ADM-005)", async () => {
    const userId = await seed();
    const reading = await db.reading.findFirstOrThrow({ where: { userId } });
    await db.readingFeedback.create({ data: { readingId: reading.id, userId, rating: -1, promptVersion: "interpretation-v2", model: "model-priced" } });
    const r = await getMetrics("/api/v1/admin/metrics?range=24h", basic(ADMIN_USER, ADMIN_PASS));
    expect(r.status).toBe(200);
    const body = (await r.json()) as { feedback: unknown };
    expect(body.feedback).toEqual({
      up: 0,
      down: 1,
      helpfulRate: 0,
      byVersion: [{ promptVersion: "interpretation-v2", model: "model-priced", up: 0, down: 1, helpfulRate: 0 }],
    });
    expect(r.text).not.toContain(userId);
    expect(r.text).not.toContain(reading.id);
    expect(r.text).not.toContain(SECRET_QUESTION);
  });

  it("accepts each documented range and rejects others with 400", async () => {
    const auth = basic(ADMIN_USER, ADMIN_PASS);
    for (const range of ["24h", "7d", "30d"]) {
      const r = await getMetrics(`/api/v1/admin/metrics?range=${range}`, auth);
      expect(r.status).toBe(200);
      expect(((await r.json()) as MetricsBody).range).toBe(range);
    }
    const bad = await getMetrics("/api/v1/admin/metrics?range=1y", auth);
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
  });
});
