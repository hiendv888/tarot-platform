// Implements: FR-READ-001, FR-READ-003, FR-READ-004, FR-READ-010, FR-READ-018, FR-READ-021, FR-HIST-002
// POST /api/v1/readings/{id}/interpret qua route handler thật + PostgreSQL thật. getProvider được thay bằng
// FakeProvider (không gọi OpenAI); cấu hình AI đọc từ env như production.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ai = vi.hoisted(() => ({ getProvider: vi.fn() }));

vi.mock("next/headers", async () => (await import("@/tests/helpers/cookies")).nextHeadersMock);
vi.mock("@/lib/db", async () => ({ getDb: (await import("@/tests/helpers/db")).testDb }));
vi.mock("@/modules/ai/provider-factory", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/ai/provider-factory")>()),
  getProvider: ai.getProvider,
}));

import { POST as interpretRoute, maxDuration } from "@/app/api/v1/readings/[id]/interpret/route";
import { POST as createRoute } from "@/app/api/v1/readings/route";
import { POST as postSession } from "@/app/api/v1/session/route";
import { aiConfig, INTERPRET_MAX_DURATION_S, INTERPRET_PROVIDER_BUDGET_MS, loadConfig, resetConfigCache, type AppConfig } from "@/lib/config";
import { RETRY_DEFAULTS } from "@/modules/ai/retry";
import { ProviderError } from "@/modules/ai/provider";
import { interpretBodySchema } from "@/modules/ai/schemas";
import { FakeProvider } from "@/modules/ai/providers/fake-provider";
import { closeDb, resetDb, testDb, TEST_DATABASE_URL } from "@/tests/helpers/db";
import { callRoute } from "@/tests/helpers/route";
import { seedAiRequests, seedReading } from "@/tests/helpers/reading-fixtures";

const db = testDb();
const SECRET = "lane-h-interpret-route-secret-0123456789abcdef";
const ENV_KEYS = [
  "ANONYMOUS_SESSION_SECRET",
  "DATABASE_URL",
  "AI_PROVIDER",
  "OPENAI_API_KEY",
  "OPENAI_MODEL",
  "OPENAI_MODEL_READING",
  "OPENAI_MODEL_FOLLOWUP",
  "AI_MAX_REQUESTS_PER_DAY",
] as const;
const savedEnv: Record<string, string | undefined> = {};

/** Provider thật bị thay bằng FakeProvider dùng modelFor của cấu hình hiện hành (giống getProvider). */
function useFake(make: (modelFor: (k: "interpretation" | "follow_up") => string) => FakeProvider): FakeProvider[] {
  const made: FakeProvider[] = [];
  ai.getProvider.mockImplementation((cfg: AppConfig) => {
    const c = aiConfig(cfg);
    if (!c.enabled) throw new Error("test: AI disabled but getProvider called");
    const fake = make(c.modelFor);
    made.push(fake);
    return fake;
  });
  return made;
}

async function newSession(ip: string) {
  const r = await callRoute(postSession, { method: "POST", path: "/api/v1/session", ip });
  const body = (await r.json()) as { user: { id: string } };
  return { sid: r.sessionCookie!.value, id: body.user.id };
}

const interpret = (id: string, sid?: string, body?: unknown) =>
  callRoute(interpretRoute, { method: "POST", path: `/api/v1/readings/${id}/interpret`, sid, params: { id }, body });

beforeEach(async () => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  process.env.ANONYMOUS_SESSION_SECRET = SECRET;
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  process.env.AI_PROVIDER = "fake";
  for (const k of ["OPENAI_API_KEY", "OPENAI_MODEL", "OPENAI_MODEL_READING", "OPENAI_MODEL_FOLLOWUP", "AI_MAX_REQUESTS_PER_DAY"] as const) {
    delete process.env[k];
  }
  resetConfigCache();
  ai.getProvider.mockReset();
  await resetDb(db);
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  resetConfigCache();
});
afterAll(async () => {
  await resetDb(db);
  await closeDb();
});

describe("POST /api/v1/readings/{id}/interpret", () => {
  it("declares maxDuration = 120 s, and every interpretation attempt + backoff of the default config fits in it (FR-READ-021)", () => {
    expect(maxDuration).toBe(120);
    expect(maxDuration).toBe(INTERPRET_MAX_DURATION_S);
    const c = aiConfig(loadConfig({ ANONYMOUS_SESSION_SECRET: SECRET, DATABASE_URL: TEST_DATABASE_URL, AI_PROVIDER: "fake" }));
    if (!c.enabled) throw new Error("expected enabled AI config");
    const backoff = Array.from({ length: c.readingMaxAttempts - 1 }, (_, i) => RETRY_DEFAULTS.baseMs * 2 ** i + RETRY_DEFAULTS.jitterMs);
    const worstCase = c.readingMaxAttempts * c.readingTimeoutMs + backoff.reduce((a, b) => a + b, 0);
    expect(worstCase).toBeLessThanOrEqual(INTERPRET_PROVIDER_BUDGET_MS);
    expect(INTERPRET_PROVIDER_BUDGET_MS).toBeLessThan(maxDuration * 1000);
  });

  it("200 completed for a reading created via POST /readings, with the exact contract shape and private no-store", async () => {
    const fakes = useFake((modelFor) => FakeProvider.auto({ modelFor }));
    const created = await callRoute(createRoute, {
      method: "POST",
      path: "/api/v1/readings",
      body: { question: "Tình cảm của tôi tháng này?", topic: "love", spread_type: "three_cards" },
    });
    const sid = created.sessionCookie!.value;
    const reading = (await created.json()) as { id: string };

    const r = await interpret(reading.id, sid, { idempotency_key: "ui-key-0001" });

    expect(r.status).toBe(200);
    expect(r.res.headers.get("cache-control")).toBe("private, no-store");
    const body = (await r.json()) as Record<string, unknown> & {
      interpretation: Record<string, unknown> & { cards_analysis: Record<string, unknown>[] };
      usage: Record<string, unknown>;
    };
    expect(Object.keys(body).sort()).toEqual(["interpretation", "reading_id", "status", "usage"]);
    expect(body.reading_id).toBe(reading.id);
    expect(body.status).toBe("completed");
    expect(Object.keys(body.interpretation).sort()).toEqual(
      ["advice", "cards_analysis", "challenges", "overall_interpretation", "positive_aspects", "reflection_questions", "summary"],
    );
    expect(Object.keys(body.interpretation.cards_analysis[0]).sort()).toEqual(["card_name", "interpretation", "orientation", "position"]);
    expect(Object.keys(body.usage).sort()).toEqual(["input_tokens", "output_tokens"]);
    expect(fakes).toHaveLength(1);
    expect(fakes[0].calls).toBe(1);
    expect(await db.aiRequest.count({ where: { readingId: reading.id, idempotencyKey: "ui-key-0001", status: "SUCCEEDED" } })).toBe(1);

    const again = await interpret(reading.id, sid);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(body);
    expect(fakes.reduce((n, f) => n + f.calls, 0)).toBe(1);
  });

  it("202 { reading_id, status: interpreting } while another request holds a fresh claim", async () => {
    useFake((modelFor) => FakeProvider.scripted([], { modelFor }));
    const s = await newSession("198.51.100.81");
    const reading = await seedReading(db, s.id, { status: "INTERPRETING", interpretStartedAt: new Date(Date.now() - 5_000) });
    const r = await interpret(reading.id, s.sid);
    expect(r.status).toBe(202);
    expect(await r.json()).toEqual({ reading_id: reading.id, status: "interpreting" });
  });

  it("404 identical for another user's reading, no session and a non-UUID id; nothing changes", async () => {
    const fakes = useFake((modelFor) => FakeProvider.scripted([], { modelFor }));
    const a = await newSession("198.51.100.82");
    const b = await newSession("198.51.100.83");
    const reading = await seedReading(db, a.id);

    const other = await interpret(reading.id, b.sid);
    const anonymous = await interpret(reading.id);
    const garbage = await interpret("not-a-uuid", a.sid);
    for (const r of [other, anonymous, garbage]) {
      expect(r.status).toBe(404);
      expect(await r.json()).toEqual({ error: { code: "NOT_FOUND", message: "Không tìm thấy." } });
    }
    expect(fakes.reduce((n, f) => n + f.calls, 0)).toBe(0);
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).status).toBe("PENDING");
  });

  it("503 AI_NOT_CONFIGURED when AI_PROVIDER=openai has no key; reading stays PENDING", async () => {
    process.env.AI_PROVIDER = "openai";
    resetConfigCache();
    const s = await newSession("198.51.100.84");
    const reading = await seedReading(db, s.id);
    const r = await interpret(reading.id, s.sid);
    expect(r.status).toBe(503);
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("AI_NOT_CONFIGURED");
    expect(ai.getProvider).not.toHaveBeenCalled();
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).status).toBe("PENDING");
  });

  it("503 AI_DAILY_CAP_REACHED with Retry-After when AI_MAX_REQUESTS_PER_DAY rows exist today; 0 calls, reading stays PENDING", async () => {
    process.env.AI_MAX_REQUESTS_PER_DAY = "1";
    resetConfigCache();
    const fakes = useFake((modelFor) => FakeProvider.scripted([], { modelFor }));
    const s = await newSession("198.51.100.89");
    const reading = await seedReading(db, s.id);
    await seedAiRequests(db, null, 1);
    const r = await interpret(reading.id, s.sid);
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({
      error: { code: "AI_DAILY_CAP_REACHED", message: "Hệ thống đã đạt giới hạn luận giải hôm nay. Vui lòng quay lại vào ngày mai." },
    });
    expect(Number(r.res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(fakes.reduce((n, f) => n + f.calls, 0)).toBe(0);
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).status).toBe("PENDING");
    expect(await db.aiRequest.count()).toBe(1);
  });

  it("504 AI_TIMEOUT envelope without any interpretation content after 3 timeouts", async () => {
    useFake((modelFor) =>
      FakeProvider.scripted(
        [{ error: new ProviderError("AI_TIMEOUT") }, { error: new ProviderError("AI_TIMEOUT") }, { error: new ProviderError("AI_TIMEOUT") }],
        { modelFor },
      ),
    );
    const s = await newSession("198.51.100.85");
    const reading = await seedReading(db, s.id);
    const r = await interpret(reading.id, s.sid);
    expect(r.status).toBe(504);
    expect(await r.json()).toEqual({
      error: { code: "AI_TIMEOUT", message: "Luận giải mất quá nhiều thời gian. Vui lòng thử lại." },
    });
    expect(await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).toMatchObject({ status: "FAILED", failureCount: 1 });
  });

  it("422 CRISIS_DETECTED with details.resources; reading becomes BLOCKED_SAFETY", async () => {
    useFake((modelFor) => FakeProvider.scripted([], { modelFor }));
    const s = await newSession("198.51.100.86");
    const reading = await seedReading(db, s.id, { question: "Tôi muốn tự tử thì sao?" });
    const r = await interpret(reading.id, s.sid);
    expect(r.status).toBe(422);
    const body = (await r.json()) as { error: { code: string; details: { resources: { number: string }[] } } };
    expect(body.error.code).toBe("CRISIS_DETECTED");
    expect(body.error.details.resources.map((x) => x.number)).toEqual(["115", "113", "111"]);
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).status).toBe("BLOCKED_SAFETY");
  });

  it("400 VALIDATION_ERROR for an idempotency_key longer than 100 characters", async () => {
    useFake((modelFor) => FakeProvider.scripted([], { modelFor }));
    const s = await newSession("198.51.100.87");
    const reading = await seedReading(db, s.id);
    const r = await interpret(reading.id, s.sid, { idempotency_key: "k".repeat(101) });
    expect(r.status).toBe(400);
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).status).toBe("PENDING");
  });

  // Review m5 (R5): idempotency_key được lưu vào ai_requests — không cho client nhét văn bản tự do.
  it("400 VALIDATION_ERROR for an idempotency_key outside [A-Za-z0-9:_-]", async () => {
    useFake((modelFor) => FakeProvider.scripted([], { modelFor }));
    const s = await newSession("198.51.100.88");
    const reading = await seedReading(db, s.id);
    for (const key of ["câu hỏi riêng tư", "has space", "a/b", "key;drop"]) {
      const r = await interpret(reading.id, s.sid, { idempotency_key: key });
      expect(r.status, key).toBe(400);
      expect(((await r.json()) as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
    }
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).status).toBe("PENDING");
    expect(await db.aiRequest.count({ where: { readingId: reading.id } })).toBe(0);
    // Định dạng client thật vẫn hợp lệ ở tầng schema (interpret:{uuid}:{n}).
    expect(interpretBodySchema.safeParse({ idempotency_key: `interpret:${reading.id}:1` }).success).toBe(true);
  });

  it("FR-READ-018 OPENAI_MODEL_READING=m-read is recorded on the reading and on ai_requests", async () => {
    process.env.AI_PROVIDER = "openai";
    process.env.OPENAI_API_KEY = "test-openai-key-placeholder";
    process.env.OPENAI_MODEL_READING = "m-read";
    process.env.OPENAI_MODEL_FOLLOWUP = "m-follow";
    resetConfigCache();
    useFake((modelFor) => FakeProvider.auto({ modelFor }));
    const s = await newSession("198.51.100.88");
    const reading = await seedReading(db, s.id);
    const r = await interpret(reading.id, s.sid);
    expect(r.status).toBe(200);
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).model).toBe("m-read");
    expect((await db.aiRequest.findFirstOrThrow({ where: { readingId: reading.id } })).model).toBe("m-read");
  });
});
