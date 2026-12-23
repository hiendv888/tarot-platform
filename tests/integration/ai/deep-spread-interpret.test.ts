// Implements: FR-READ-022, FR-READ-023, FR-READ-024 — luận giải spread chuyên sâu (Ngã rẽ 5 lá, Thập tự Celtic 10 lá) dùng ngân sách
// theo số lá và mô tả vị trí từ SPREAD_CONFIG; không rơi vào TOKEN_BUDGET_EXCEEDED với dữ liệu lá thật. Attempt theo
// deadline của ngân sách provider (review fix 2026-12-23): 10 lá bị validator từ chối giữa chừng vẫn được thử lại với phần
// thời gian còn lại; attempt đầu hết 110 s thì không thử lại.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { INTERPRET_PROVIDER_BUDGET_MS } from "@/lib/config";
import { AppError } from "@/lib/http/errors";
import { interpretReading, type InterpretDeps } from "@/modules/ai/interpretation-service";
import { ProviderError, type AIProvider } from "@/modules/ai/provider";
import { FakeProvider, type FakeStep } from "@/modules/ai/providers/fake-provider";
import { INTERPRETATION_PROMPT_VERSION } from "@/modules/ai/prompts/interpretation.prompt";
import { RETRY_DEFAULTS } from "@/modules/ai/retry";
import { createReading } from "@/modules/reading/reading-service";
import { SPREAD_CONFIG } from "@/modules/reading/spread-config";
import { closeDb, resetDb, testDb } from "@/tests/helpers/db";
import { noSleep, testAiConfig, testModelFor } from "@/tests/helpers/reading-fixtures";

const db = testDb();
const IP = "198.51.100.91";

beforeEach(() => resetDb(db));
afterAll(closeDb);

/** Mặc định production (lib/config): OPENAI_TIMEOUT_MS_READING 55 s, OPENAI_MAX_OUTPUT_TOKENS_READING 2500. */
const productionAi = () => testAiConfig({ readingTimeoutMs: 55_000, readingMaxOutputTokens: 2500, readingMaxAttempts: 2 });

async function newReading(spread: "crossroads" | "celtic_cross") {
  const user = await db.user.create({ data: {} });
  const reading = await createReading(db, {
    userId: user.id, ip: IP, question: "Mối quan hệ và công việc của tôi sẽ đi về đâu?", topic: "love", spreadType: spread,
  });
  return { user, reading };
}

async function interpretSpread(spread: "crossroads" | "celtic_cross") {
  const { user, reading } = await newReading(spread);
  const fake = FakeProvider.auto({ modelFor: testModelFor });
  const deps: InterpretDeps = { db, provider: () => fake, ai: productionAi(), sleep: noSleep, random: () => 0 };
  const res = await interpretReading(deps, { readingId: reading.id, userId: user.id, ip: IP, idempotencyKey: `deep-${spread}` });
  return { res, fake, reading };
}

/** Đồng hồ giả: provider "chạy" `elapsedMs[i]` ở attempt i, backoff cộng đúng độ trễ withRetry chọn. */
function clockedDeps(steps: FakeStep[], elapsedMs: number[]) {
  let t = 0;
  const fake = FakeProvider.scripted(steps, { modelFor: testModelFor });
  const provider: AIProvider = {
    name: "fake",
    modelFor: (kind) => fake.modelFor(kind),
    interpret: async (req) => {
      t += elapsedMs[fake.calls] ?? 0;
      return fake.interpret(req);
    },
    followUp: (req) => fake.followUp(req),
  };
  const deps: InterpretDeps = {
    db,
    provider: () => provider,
    ai: productionAi(),
    sleep: async (ms) => void (t += ms),
    random: () => 0,
    clock: () => t,
  };
  return { fake, deps };
}

describe("deep spread interpretation", () => {
  it("interprets a 10-card Celtic Cross with the 10-card budget and position roles", async () => {
    const { res, fake } = await interpretSpread("celtic_cross");
    expect(res).toMatchObject({ status: "completed" });
    expect(fake.calls).toBe(1);
    const req = fake.lastRequest!;
    expect(req.maxOutputTokens).toBe(4000);
    expect(req.timeoutMs).toBe(110_000);
    expect((req.input.match(/<card /g) ?? []).length).toBe(10);
    for (const p of SPREAD_CONFIG.celtic_cross.positions) expect(req.input, p.key).toContain(`Vai trò vị trí: ${p.hint}`);
    expect(req.input).toContain("Độ dài phân tích mỗi lá: 2 câu, câu đầu là ý chính");
    expect(req.input).toContain("(celtic_cross, nhóm chuyên sâu), 10 lá");
    const row = await db.reading.findFirstOrThrow({ where: { spreadType: "celtic_cross" } });
    expect(row).toMatchObject({ status: "COMPLETED", promptVersion: INTERPRETATION_PROMPT_VERSION });
  });

  it("interprets a 5-card crossroads with the 4–6 card budget", async () => {
    const { res, fake } = await interpretSpread("crossroads");
    expect(res).toMatchObject({ status: "completed" });
    expect(fake.lastRequest!.maxOutputTokens).toBe(2500);
    expect(fake.lastRequest!.timeoutMs).toBe(55_000);
    expect(fake.lastRequest!.input).toContain("Độ dài phân tích mỗi lá: 2–3 câu, câu đầu là ý chính");
  });

  it("10 cards: attempt 1 rejected by the validator at 46 s -> attempt 2 runs with the provider budget left after the backoff", async () => {
    const { user, reading } = await newReading("celtic_cross");
    const { fake, deps } = clockedDeps([{ text: "không phải JSON" }, { auto: true }], [46_000, 20_000]);

    const res = await interpretReading(deps, { readingId: reading.id, userId: user.id, ip: IP, idempotencyKey: "deadline-retry" });

    expect(res).toMatchObject({ status: "completed" });
    expect(fake.requests.map((r) => r.request.timeoutMs)).toEqual([
      110_000,
      INTERPRET_PROVIDER_BUDGET_MS - 46_000 - RETRY_DEFAULTS.baseMs,
    ]);
    const rows = await db.aiRequest.findMany({ where: { readingId: reading.id }, orderBy: { attempt: "asc" } });
    expect(rows.map((r) => [r.attempt, r.status, r.errorCode])).toEqual([
      [1, "FAILED", "INVALID_OUTPUT"],
      [2, "SUCCEEDED", null],
    ]);
  });

  it("10 cards: attempt 1 timing out at 110 s -> no retry, 504 AI_TIMEOUT, FAILED on the same cards", async () => {
    const { user, reading } = await newReading("celtic_cross");
    const { fake, deps } = clockedDeps([{ error: new ProviderError("AI_TIMEOUT") }, { auto: true }], [110_000]);

    const err = await interpretReading(deps, { readingId: reading.id, userId: user.id, ip: IP }).then(
      () => undefined,
      (e: unknown) => e,
    );

    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe("AI_TIMEOUT");
    expect(fake.calls).toBe(1);
    expect(await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).toMatchObject({
      status: "FAILED", failureCount: 1, lastErrorCode: "AI_TIMEOUT",
    });
  });

  it("1–3 cards keep the old behaviour: a timed-out first attempt gets a full 55 s second attempt", async () => {
    const user = await db.user.create({ data: {} });
    const reading = await createReading(db, {
      userId: user.id, ip: IP, question: "Công việc của tôi tuần này thế nào?", topic: "career", spreadType: "three_cards",
    });
    const { fake, deps } = clockedDeps([{ error: new ProviderError("AI_TIMEOUT") }, { auto: true }], [55_000, 10_000]);

    const res = await interpretReading(deps, { readingId: reading.id, userId: user.id, ip: IP });

    expect(res).toMatchObject({ status: "completed" });
    expect(fake.requests.map((r) => r.request.timeoutMs)).toEqual([55_000, 55_000]);
  });
});
