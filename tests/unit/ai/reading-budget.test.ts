// Implements: FR-READ-022 — ngân sách luận giải theo số lá; tổng thời gian chờ nằm trong maxDuration.
import { describe, expect, it } from "vitest";
import { readingBudget } from "@/modules/ai/reading-budget";
import { RETRY_DEFAULTS, backoffDelay } from "@/modules/ai/retry";

const BASE = { maxInputTokens: 4500, maxOutputTokens: 2500, timeoutMs: 55_000 };
const PROVIDER_BUDGET_MS = 115_000;

function worstCaseMs(b: { timeoutMs: number; maxAttempts: number }) {
  let total = 0;
  for (let i = 0; i < b.maxAttempts; i++) {
    total += b.timeoutMs;
    if (i < b.maxAttempts - 1) total += backoffDelay(i, RETRY_DEFAULTS.baseMs, RETRY_DEFAULTS.jitterMs, () => 1);
  }
  return total;
}

describe("readingBudget", () => {
  it.each([1, 2, 3])("keeps the configured v3 budget for %i card(s)", (n) => {
    expect(readingBudget(n, BASE, PROVIDER_BUDGET_MS)).toEqual({
      maxInputTokens: 4500, maxOutputTokens: 2500, timeoutMs: 55_000, maxAttempts: 2, cardLength: "4–6 câu",
    });
  });

  it.each([4, 5, 6])("raises input/output and shortens each card for %i cards", (n) => {
    const b = readingBudget(n, BASE, PROVIDER_BUDGET_MS);
    expect(b).toMatchObject({ maxInputTokens: 7000, maxOutputTokens: 3500, timeoutMs: 55_000, cardLength: "3–4 câu" });
    expect(b.maxAttempts).toBe(2);
  });

  it("gives the 10-card Celtic Cross a single long attempt with the largest budget", () => {
    expect(readingBudget(10, BASE, PROVIDER_BUDGET_MS)).toEqual({
      maxInputTokens: 10_000, maxOutputTokens: 5000, timeoutMs: 110_000, maxAttempts: 1, cardLength: "2–3 câu",
    });
  });

  it.each([1, 3, 4, 6, 10])("never lets attempts × timeout + backoff exceed the provider budget (%i cards)", (n) => {
    expect(worstCaseMs(readingBudget(n, BASE, PROVIDER_BUDGET_MS))).toBeLessThanOrEqual(PROVIDER_BUDGET_MS);
  });

  it("respects a configured base that is already larger than the tier minimum", () => {
    const b = readingBudget(5, { maxInputTokens: 9000, maxOutputTokens: 4000, timeoutMs: 55_000 }, PROVIDER_BUDGET_MS);
    expect(b).toMatchObject({ maxInputTokens: 9000, maxOutputTokens: 4000 });
  });

  it("caps the 10-card timeout to the provider budget", () => {
    const b = readingBudget(10, BASE, 60_000);
    expect(b.timeoutMs).toBeLessThanOrEqual(60_000);
    expect(b.maxAttempts).toBe(1);
  });
});
