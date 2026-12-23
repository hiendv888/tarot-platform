// Implements: FR-READ-022, FR-READ-024 — ngân sách luận giải theo số lá: env là núm duy nhất, mỗi bậc nhân hệ số trên base; tổng thời gian
// chờ nằm trong ngân sách provider của route (bậc 1–6 bằng số attempt tĩnh, bậc 7–10 nhờ attempt theo deadline).
import { describe, expect, it } from "vitest";
import { cardLengthFor, readingBudget } from "@/modules/ai/reading-budget";
import { RETRY_DEFAULTS, backoffDelay } from "@/modules/ai/retry";

const BASE = { maxInputTokens: 4500, maxOutputTokens: 2500, timeoutMs: 55_000 };
const PROVIDER_BUDGET_MS = 115_000;
/** Throughput output đo thật trên Preview (gpt-6.2-sol, 2026-12-23): Celtic 2017 token / 46 s, Ngã rẽ 1416 / 30 s. */
const MEASURED_OUTPUT_TOKENS_PER_S = 45;

function worstCaseMs(b: { timeoutMs: number; maxAttempts: number }) {
  let total = 0;
  for (let i = 0; i < b.maxAttempts; i++) {
    total += b.timeoutMs;
    if (i < b.maxAttempts - 1) total += backoffDelay(i, RETRY_DEFAULTS.baseMs, RETRY_DEFAULTS.jitterMs, () => 1);
  }
  return total;
}

const pick = (b: ReturnType<typeof readingBudget>) => ({
  maxInputTokens: b.maxInputTokens,
  maxOutputTokens: b.maxOutputTokens,
  timeoutMs: b.timeoutMs,
});

describe("readingBudget", () => {
  it.each([1, 2, 3])("keeps the configured v3 budget for %i card(s)", (n) => {
    expect(readingBudget(n, BASE, PROVIDER_BUDGET_MS)).toEqual({
      maxInputTokens: 4500, maxOutputTokens: 2500, timeoutMs: 55_000, maxAttempts: 2, cardLength: "3 câu, câu đầu là ý chính",
    });
  });

  it.each([4, 5, 6])("scales only the input cap (×1.6) and shortens each card for %i cards", (n) => {
    expect(readingBudget(n, BASE, PROVIDER_BUDGET_MS)).toEqual({
      maxInputTokens: 7200, maxOutputTokens: 2500, timeoutMs: 55_000, maxAttempts: 2, cardLength: "2–3 câu, câu đầu là ý chính",
    });
  });

  it.each([7, 8, 9, 10])("scales input ×2.2, output ×1.6, timeout ×2 for %i cards", (n) => {
    expect(readingBudget(n, BASE, PROVIDER_BUDGET_MS)).toMatchObject({
      maxInputTokens: 9900, maxOutputTokens: 4000, timeoutMs: 110_000, cardLength: "2 câu, câu đầu là ý chính",
    });
  });

  it("lowering the env lowers every tier proportionally (env is the only knob)", () => {
    const half = { maxInputTokens: 2250, maxOutputTokens: 1250, timeoutMs: 27_500 };
    for (const n of [1, 3, 4, 6, 7, 10]) {
      const full = pick(readingBudget(n, BASE, PROVIDER_BUDGET_MS));
      const lowered = pick(readingBudget(n, half, PROVIDER_BUDGET_MS));
      expect(lowered, `${n} lá`).toEqual({
        maxInputTokens: full.maxInputTokens / 2,
        maxOutputTokens: full.maxOutputTokens / 2,
        timeoutMs: full.timeoutMs / 2,
      });
    }
  });

  it("a larger env is not floored or capped by tier minimums: the deep tiers grow with it", () => {
    const big = readingBudget(5, { maxInputTokens: 9000, maxOutputTokens: 4000, timeoutMs: 55_000 }, PROVIDER_BUDGET_MS);
    expect(big).toMatchObject({ maxInputTokens: 14_400, maxOutputTokens: 4000 });
  });

  it("rounds every scaled value to a whole number", () => {
    for (const n of [1, 5, 10]) {
      const b = readingBudget(n, { maxInputTokens: 3333, maxOutputTokens: 1777, timeoutMs: 33_333 }, PROVIDER_BUDGET_MS);
      for (const v of Object.values(pick(b))) expect(Number.isInteger(v), `${n} lá: ${v}`).toBe(true);
    }
    expect(readingBudget(10, { maxInputTokens: 3333, maxOutputTokens: 1777, timeoutMs: 33_333 }, PROVIDER_BUDGET_MS)).toMatchObject({
      maxInputTokens: 7333, maxOutputTokens: 2843, timeoutMs: 66_666,
    });
  });

  it("keeps the deep-tier output cap within what the measured throughput produces before the timeout (default env)", () => {
    const b = readingBudget(10, BASE, PROVIDER_BUDGET_MS);
    expect(b.maxOutputTokens).toBeLessThanOrEqual((b.timeoutMs / 1000) * MEASURED_OUTPUT_TOKENS_PER_S);
  });

  it("caps the scaled timeout to the provider budget", () => {
    expect(readingBudget(10, BASE, 60_000).timeoutMs).toBe(60_000);
    expect(readingBudget(10, { ...BASE, timeoutMs: 70_000 }, PROVIDER_BUDGET_MS).timeoutMs).toBe(PROVIDER_BUDGET_MS);
    for (let n = 1; n <= 10; n++) {
      expect(readingBudget(n, { ...BASE, timeoutMs: PROVIDER_BUDGET_MS }, PROVIDER_BUDGET_MS).timeoutMs).toBeLessThanOrEqual(PROVIDER_BUDGET_MS);
    }
  });

  it("allows a second, deadline-gated attempt for the 10-card tier (review: one attempt failed closed at 46 s)", () => {
    expect(readingBudget(10, BASE, PROVIDER_BUDGET_MS).maxAttempts).toBe(2);
    expect(readingBudget(1, { ...BASE, timeoutMs: 100_000 }, PROVIDER_BUDGET_MS).maxAttempts).toBe(2);
  });

  it("keeps the static attempt count where full-length attempts fit (30 s ⇒ 3)", () => {
    expect(readingBudget(2, { ...BASE, timeoutMs: 30_000 }, PROVIDER_BUDGET_MS).maxAttempts).toBe(RETRY_DEFAULTS.maxAttempts);
  });

  it.each([1, 3, 4, 6])("1–6 cards: full-length attempts × timeout + backoff still fit the provider budget (%i cards)", (n) => {
    expect(worstCaseMs(readingBudget(n, BASE, PROVIDER_BUDGET_MS))).toBeLessThanOrEqual(PROVIDER_BUDGET_MS);
  });
});

describe("cardLengthFor", () => {
  it.each([
    [1, "3 câu, câu đầu là ý chính"],
    [3, "3 câu, câu đầu là ý chính"],
    [4, "2–3 câu, câu đầu là ý chính"],
    [6, "2–3 câu, câu đầu là ý chính"],
    [7, "2 câu, câu đầu là ý chính"],
    [10, "2 câu, câu đầu là ý chính"],
  ])("%i card(s) -> %s per card", (n, expected) => {
    expect(cardLengthFor(n)).toBe(expected);
    expect(readingBudget(n, BASE, PROVIDER_BUDGET_MS).cardLength).toBe(expected);
  });
});
