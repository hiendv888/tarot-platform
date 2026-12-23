// Implements: FR-READ-021, FR-READ-022 — attempt luận giải theo deadline của ngân sách provider: timeout mỗi attempt là phần
// còn lại (không quá timeout của bậc), chỉ thử lại khi sau backoff tệ nhất còn ≥ MIN_RETRY_ATTEMPT_MS; tổng thời gian chờ
// không bao giờ vượt ngân sách provider, kể cả spread 10 lá có attempt thứ hai.
import { describe, expect, it } from "vitest";
import { attemptDeadline, MIN_RETRY_ATTEMPT_MS } from "@/modules/ai/attempt-deadline";
import { InvalidOutputError } from "@/modules/ai/output-validator";
import { ProviderError } from "@/modules/ai/provider";
import { isRetryable, RETRY_DEFAULTS, withRetry } from "@/modules/ai/retry";

const PROVIDER_BUDGET_MS = 115_000;
const WORST_FIRST_BACKOFF_MS = RETRY_DEFAULTS.baseMs + RETRY_DEFAULTS.jitterMs;

function fakeClock() {
  let t = 0;
  return { now: () => t, advance: (ms: number) => void (t += ms) };
}

describe("attemptDeadline", () => {
  it("10 cards: attempt 1 rejected by the validator at 46 s -> retry with the time left after the backoff", () => {
    const clock = fakeClock();
    const d = attemptDeadline(110_000, PROVIDER_BUDGET_MS, clock.now);
    expect(d.timeoutForNextAttempt()).toBe(110_000);
    clock.advance(46_000);
    expect(d.canRetryAfter(1)).toBe(true);
    clock.advance(RETRY_DEFAULTS.baseMs); // backoff thật với jitter 0
    expect(d.timeoutForNextAttempt()).toBe(PROVIDER_BUDGET_MS - 46_000 - RETRY_DEFAULTS.baseMs);
  });

  it("10 cards: attempt 1 timing out at 110 s -> no retry", () => {
    const clock = fakeClock();
    const d = attemptDeadline(110_000, PROVIDER_BUDGET_MS, clock.now);
    clock.advance(110_000);
    expect(d.canRetryAfter(1)).toBe(false);
  });

  it("1–6 cards (55 s): a timed-out first attempt still gets a full 55 s second attempt, and no third", () => {
    const clock = fakeClock();
    const d = attemptDeadline(55_000, PROVIDER_BUDGET_MS, clock.now);
    expect(d.timeoutForNextAttempt()).toBe(55_000);
    clock.advance(55_000);
    expect(d.canRetryAfter(1)).toBe(true);
    clock.advance(WORST_FIRST_BACKOFF_MS);
    expect(d.timeoutForNextAttempt()).toBe(55_000);
    clock.advance(55_000);
    expect(d.canRetryAfter(2)).toBe(false);
  });

  it("needs MIN_RETRY_ATTEMPT_MS left after the worst-case backoff (boundary)", () => {
    expect(MIN_RETRY_ATTEMPT_MS).toBe(30_000);
    const atBoundary = fakeClock();
    const ok = attemptDeadline(110_000, PROVIDER_BUDGET_MS, atBoundary.now);
    atBoundary.advance(PROVIDER_BUDGET_MS - MIN_RETRY_ATTEMPT_MS - WORST_FIRST_BACKOFF_MS);
    expect(ok.canRetryAfter(1)).toBe(true);
    const past = fakeClock();
    const late = attemptDeadline(110_000, PROVIDER_BUDGET_MS, past.now);
    past.advance(PROVIDER_BUDGET_MS - MIN_RETRY_ATTEMPT_MS - WORST_FIRST_BACKOFF_MS + 1);
    expect(late.canRetryAfter(1)).toBe(false);
  });

  it("never hands out a non-positive timeout", () => {
    const clock = fakeClock();
    const d = attemptDeadline(110_000, PROVIDER_BUDGET_MS, clock.now);
    clock.advance(PROVIDER_BUDGET_MS + 5_000);
    expect(d.timeoutForNextAttempt()).toBeGreaterThanOrEqual(1);
  });

  // Ghép đúng như tracked-call: withRetry + shouldRetry (retryable VÀ còn thời gian) + timeout tính lúc attempt bắt đầu.
  it.each([
    [110_000, 0.05],
    [110_000, 0.42],
    [110_000, 1],
    [55_000, 0.1],
    [55_000, 1],
    [30_000, 0.5],
    [30_000, 1],
  ])("tier timeout %i ms, each attempt failing after %f of its timeout: attempts + backoff stay within the provider budget", async (tierTimeoutMs, fraction) => {
    for (const jitter of [0, 0.999]) {
      const clock = fakeClock();
      const d = attemptDeadline(tierTimeoutMs, PROVIDER_BUDGET_MS, clock.now);
      let failed = 0;
      const timeouts: number[] = [];
      await withRetry(
        async () => {
          const timeoutMs = d.timeoutForNextAttempt();
          timeouts.push(timeoutMs);
          clock.advance(Math.min(timeoutMs, Math.ceil(tierTimeoutMs * fraction)));
          failed += 1;
          throw fraction === 1 ? new ProviderError("AI_TIMEOUT") : new InvalidOutputError("not_json");
        },
        {
          maxAttempts: RETRY_DEFAULTS.maxAttempts,
          sleep: async (ms) => clock.advance(ms),
          random: () => jitter,
          shouldRetry: (error) => isRetryable(error) && d.canRetryAfter(failed),
        },
      ).catch(() => undefined);
      expect(clock.now(), `jitter ${jitter}, timeouts ${timeouts.join("/")}`).toBeLessThanOrEqual(PROVIDER_BUDGET_MS);
      expect(timeouts.every((t) => t <= tierTimeoutMs)).toBe(true);
    }
  });
});
