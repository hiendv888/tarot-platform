// Implements: FR-READ-010, FR-READ-021
import { describe, expect, it, vi } from "vitest";
import { ProviderError } from "@/modules/ai/provider";
import { attemptsWithin, withRetry, type AttemptReport } from "@/modules/ai/retry";

const noSleep = () => vi.fn(async (ms: number) => void ms);

describe("withRetry", () => {
  it("returns the first successful value without sleeping", async () => {
    const sleep = noSleep();
    const fn = vi.fn(async () => "ok");
    await expect(withRetry(fn, { sleep, random: () => 0 })).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("timeout x3 -> 3 attempts then throws the last error", async () => {
    const sleep = noSleep();
    const fn = vi.fn(async () => {
      throw new ProviderError("AI_TIMEOUT");
    });
    const err = await withRetry(fn, { sleep, random: () => 0 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect((err as ProviderError).code).toBe("AI_TIMEOUT");
    expect(fn).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it("401 (AI_AUTH_ERROR) -> exactly 1 attempt, no retry", async () => {
    const sleep = noSleep();
    const fn = vi.fn(async () => {
      throw new ProviderError("AI_AUTH_ERROR");
    });
    await expect(withRetry(fn, { sleep })).rejects.toMatchObject({ code: "AI_AUTH_ERROR", retryable: false });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("does not retry bad request, refusal or incomplete output", async () => {
    for (const code of ["AI_BAD_REQUEST", "AI_REFUSED", "AI_INCOMPLETE"] as const) {
      const fn = vi.fn(async () => {
        throw new ProviderError(code);
      });
      await expect(withRetry(fn, { sleep: noSleep() })).rejects.toMatchObject({ code });
      expect(fn).toHaveBeenCalledTimes(1);
    }
  });

  it("retries rate limit and unavailable, then succeeds", async () => {
    const fn = vi
      .fn<(attempt: number) => Promise<string>>()
      .mockRejectedValueOnce(new ProviderError("AI_RATE_LIMITED"))
      .mockRejectedValueOnce(new ProviderError("AI_UNAVAILABLE"))
      .mockResolvedValueOnce("third");
    await expect(withRetry(fn, { sleep: noSleep(), random: () => 0 })).resolves.toBe("third");
    expect(fn.mock.calls.map((c) => c[0])).toEqual([1, 2, 3]);
  });

  it("backoff grows exponentially: 500ms * 2^n + jitter in [0, 250]", async () => {
    const run = async (random: () => number) => {
      const sleep = noSleep();
      await withRetry(
        async () => {
          throw new ProviderError("AI_TIMEOUT");
        },
        { sleep, random },
      ).catch(() => undefined);
      return sleep.mock.calls.map((c) => c[0]);
    };
    expect(await run(() => 0)).toEqual([500, 1000]);
    expect(await run(() => 0.999999)).toEqual([750, 1250]);
    const mid = await run(() => 0.5);
    expect(mid[1]).toBeGreaterThan(mid[0]);
  });

  it("retries any error flagged retryable (e.g. invalid output), not plain errors", async () => {
    const flagged = Object.assign(new Error("invalid output"), { retryable: true });
    const a = vi.fn(async () => {
      throw flagged;
    });
    await expect(withRetry(a, { sleep: noSleep() })).rejects.toBe(flagged);
    expect(a).toHaveBeenCalledTimes(3);

    const b = vi.fn(async () => {
      throw new TypeError("bug");
    });
    await expect(withRetry(b, { sleep: noSleep() })).rejects.toBeInstanceOf(TypeError);
    expect(b).toHaveBeenCalledTimes(1);
  });

  it("reports every attempt through onAttempt so callers can record ai_requests rows", async () => {
    const reports: AttemptReport<string>[] = [];
    const fn = vi
      .fn<(attempt: number) => Promise<string>>()
      .mockRejectedValueOnce(new ProviderError("AI_TIMEOUT"))
      .mockResolvedValueOnce("done");
    await withRetry(fn, {
      sleep: noSleep(),
      random: () => 0,
      onAttempt: async (r) => {
        reports.push(r);
      },
    });
    expect(reports).toHaveLength(2);
    expect(reports[0]).toMatchObject({ attempt: 1, ok: false, willRetry: true, delayMs: 500 });
    expect(reports[1]).toMatchObject({ attempt: 2, ok: true, value: "done" });
  });

  it("marks the final failed attempt with willRetry=false", async () => {
    const reports: AttemptReport<string>[] = [];
    await withRetry(
      async () => {
        throw new ProviderError("AI_UNAVAILABLE");
      },
      { sleep: noSleep(), onAttempt: (r) => void reports.push(r) },
    ).catch(() => undefined);
    expect(reports.map((r) => (r.ok ? "ok" : r.willRetry))).toEqual([true, true, false]);
  });

  it("respects a custom maxAttempts", async () => {
    const fn = vi.fn(async () => {
      throw new ProviderError("AI_TIMEOUT");
    });
    await withRetry(fn, { sleep: noSleep(), maxAttempts: 1 }).catch(() => undefined);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

// FR-READ-021: số attempt luận giải sao cho mọi attempt chạy hết timeout + backoff tệ nhất (500·2^n + 250) vừa ngân sách.
describe("attemptsWithin", () => {
  it("counts the worst-case backoff between attempts", () => {
    expect(attemptsWithin(115_000, 55_000)).toBe(2); // 55 000 + 750 + 55 000 = 110 750
    expect(attemptsWithin(110_749, 55_000)).toBe(1);
    expect(attemptsWithin(115_000, 37_000)).toBe(3); // 37 000 + 750 + 37 000 + 1 250 + 37 000 = 113 000
    expect(attemptsWithin(112_999, 37_000)).toBe(2);
  });

  it("never exceeds the default retry ceiling and never goes below one attempt", () => {
    expect(attemptsWithin(1_000_000, 1_000)).toBe(3);
    expect(attemptsWithin(10_000, 60_000)).toBe(1);
  });
});
