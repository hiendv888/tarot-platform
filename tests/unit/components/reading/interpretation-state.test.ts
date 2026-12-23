// Implements: FR-UI-008, FR-HIST-008, FR-UI-011 — quyết định tự gọi interpret (chỉ PENDING/INTERPRETING; FAILED chờ
// người dùng bấm "Thử lại"), khoá idempotency theo lần thử, ánh xạ lỗi → trạng thái hiển thị, và logic poll khi nhận
// 202 (2 s một lần, tối đa 60 s).
import { describe, expect, it } from "vitest";
import {
  clientFailure,
  parseReadingDetail,
  type ApiFailure,
  type ApiResult,
  type ReadingDetail,
} from "@/components/reading/api-client";
import {
  MAX_INTERPRET_FAILURES,
  POLL_INTERVAL_MS,
  POLL_MAX_MS,
  createInterpretRunner,
  initialInterpretView,
  interpretFailureCopy,
  interpretKey,
  nextPollStep,
  runInterpretation,
  shouldAutoInterpret,
  viewFromFailure,
  type InterpretDeps,
} from "@/components/reading/interpretation-state";
import { READING_ID, completedReadingDto, readingDto } from "@/tests/helpers/ui-fixtures";

function detail(overrides: Record<string, unknown> = {}): ReadingDetail {
  const parsed = parseReadingDetail(readingDto(overrides));
  if (!parsed) throw new Error("fixture invalid");
  return parsed;
}

const completed = (() => {
  const parsed = parseReadingDetail(completedReadingDto());
  if (!parsed) throw new Error("fixture invalid");
  return parsed;
})();

function failure(code: string, status: number, retryAfterSec: number | null = null): ApiFailure {
  return { ok: false, code, status, message: "", details: null, retryAfterSec };
}

describe("interpretation state: auto interpret", () => {
  it("interprets a pending or interpreting reading on load", () => {
    expect(shouldAutoInterpret(detail({ status: "pending" }))).toBe(true);
    expect(shouldAutoInterpret(detail({ status: "interpreting" }))).toBe(true);
  });

  it("never re-interprets a failed reading on open — only the user's 'Thử lại' does (R6, FR-HIST-008)", () => {
    expect(shouldAutoInterpret(detail({ status: "failed", failure_count: 0 }))).toBe(false);
    expect(shouldAutoInterpret(detail({ status: "failed", failure_count: 1 }))).toBe(false);
    expect(shouldAutoInterpret(detail({ status: "failed", failure_count: MAX_INTERPRET_FAILURES }))).toBe(false);
  });

  it("never calls interpret for a completed or blocked reading (BR12, R4)", () => {
    expect(shouldAutoInterpret(completed)).toBe(false);
    expect(shouldAutoInterpret(detail({ status: "blocked_safety" }))).toBe(false);
  });

  it("derives the initial view from the server status", () => {
    expect(initialInterpretView(completed)).toMatchObject({ kind: "ready" });
    expect(initialInterpretView(detail({ status: "pending" }))).toEqual({ kind: "loading" });
    expect(initialInterpretView(detail({ status: "blocked_safety" }))).toMatchObject({ kind: "crisis" });
    expect(initialInterpretView(detail({ status: "failed", failure_count: 3 }))).toMatchObject({
      kind: "failed",
      code: "RETRY_LIMIT_REACHED",
      canRetry: false,
    });
  });

  it("opens a failed reading with retries left on the error state with 'Thử lại', not on loading", () => {
    expect(initialInterpretView(detail({ status: "failed", failure_count: 1 }))).toEqual({
      kind: "failed",
      code: "INTERPRET_FAILED",
      canRetry: true,
      retryAfterSec: null,
    });
    const copy = interpretFailureCopy(initialInterpretView(detail({ status: "failed", failure_count: 2 })));
    expect(copy.title).toBe("Chưa luận giải được");
  });

  it("uses a stable key per reading and attempt", () => {
    expect(interpretKey(READING_ID, 1)).toBe(`interpret:${READING_ID}:1`);
    expect(interpretKey(READING_ID, 2)).not.toBe(interpretKey(READING_ID, 1));
    expect(interpretKey(READING_ID, 1).length).toBeLessThanOrEqual(100);
  });
});

describe("interpretation state: failures", () => {
  it("shows the support screen on 422 CRISIS_DETECTED", () => {
    const view = viewFromFailure(failure("CRISIS_DETECTED", 422));
    expect(view.kind).toBe("crisis");
    if (view.kind === "crisis") expect(view.resources.map((r) => r.number)).toEqual(["115", "113", "111"]);
  });

  it("reports AI_NOT_CONFIGURED as unavailable (cards stay visible)", () => {
    expect(viewFromFailure(failure("AI_NOT_CONFIGURED", 503))).toEqual({ kind: "unavailable" });
  });

  it.each([
    ["RETRY_LIMIT_REACHED", 409, false],
    ["AI_QUOTA_EXCEEDED", 429, false],
    ["NOT_FOUND", 404, false],
    ["RATE_LIMITED", 429, true],
    ["AI_TIMEOUT", 504, true],
    ["AI_UNAVAILABLE", 502, true],
    ["INVALID_OUTPUT", 502, true],
    ["NETWORK_ERROR", 0, true],
    ["TIMEOUT", 0, true],
  ])("%s (%i) → failed, retry allowed: %s", (code, status, canRetry) => {
    expect(viewFromFailure(failure(code, status))).toMatchObject({ kind: "failed", code, canRetry });
  });

  it("never exposes the raw server message in the copy", () => {
    const copy = interpretFailureCopy({ kind: "failed", code: "AI_TIMEOUT", canRetry: true, retryAfterSec: null });
    expect(copy.title.length).toBeGreaterThan(0);
    expect(copy.body).not.toContain("…");
  });

  it("mentions the wait when rate limited with Retry-After", () => {
    const copy = interpretFailureCopy({ kind: "failed", code: "RATE_LIMITED", canRetry: true, retryAfterSec: 150 });
    expect(copy.detail).toContain("3 phút");
  });
});

describe("interpretation state: run interpret then poll", () => {
  function deps(overrides: Partial<InterpretDeps> & { readings?: ApiResult<ReadingDetail>[] } = {}) {
    let clock = 0;
    const polls: number[] = [];
    const readings = overrides.readings ?? [];
    const d: InterpretDeps & { keys: string[]; polls: number[] } = {
      keys: [],
      polls,
      interpret: async (key) => {
        d.keys.push(key);
        return { ok: true, status: 202, data: { kind: "interpreting" } };
      },
      fetchReading: async () => {
        polls.push(clock);
        return readings[Math.min(polls.length - 1, readings.length - 1)] ?? { ok: true, status: 200, data: detail({ status: "interpreting" }) };
      },
      sleep: async (ms) => {
        clock += ms;
      },
      now: () => clock,
      isActive: () => true,
      ...overrides,
    };
    return d;
  }

  it("returns the interpretation directly on 200 without polling", async () => {
    const d = deps({ interpret: async () => ({ ok: true, status: 200, data: { kind: "completed", interpretation: completed.interpretation! } }) });
    expect(await runInterpretation("interpret:x:1", d)).toMatchObject({ kind: "ready" });
    expect(d.polls).toEqual([]);
  });

  it("maps an error response without polling", async () => {
    const d = deps({ interpret: async () => failure("AI_TIMEOUT", 504) });
    expect(await runInterpretation("interpret:x:1", d)).toMatchObject({ kind: "failed", code: "AI_TIMEOUT", canRetry: true });
    expect(d.polls).toEqual([]);
  });

  it("polls every 2 s after 202 until the reading completes", async () => {
    const d = deps({
      readings: [
        { ok: true, status: 200, data: detail({ status: "interpreting" }) },
        { ok: true, status: 200, data: completed },
      ],
    });
    expect(await runInterpretation("interpret:x:1", d)).toMatchObject({ kind: "ready" });
    expect(d.polls).toEqual([2_000, 4_000]);
  });

  it("stops after 60 s of polling with a retryable timeout", async () => {
    const d = deps();
    expect(await runInterpretation("interpret:x:1", d)).toMatchObject({ kind: "failed", code: "POLL_TIMEOUT" });
    expect(d.polls).toHaveLength(POLL_MAX_MS / POLL_INTERVAL_MS);
  });

  it("returns null (and stops polling) once the page is gone", async () => {
    let active = true;
    const d = deps({
      isActive: () => active,
      sleep: async () => {
        active = false;
      },
    });
    expect(await runInterpretation("interpret:x:1", d)).toBeNull();
    expect(d.polls).toEqual([]);
  });
});

describe("interpretation state: polling after 202", () => {
  it("polls every 2 s for at most 60 s", () => {
    expect(POLL_INTERVAL_MS).toBe(2_000);
    expect(POLL_MAX_MS).toBe(130_000);
  });

  it("settles on the stored interpretation once completed", () => {
    const step = nextPollStep({ ok: true, status: 200, data: completed }, 4_000);
    expect(step).toMatchObject({ kind: "settle", view: { kind: "ready" } });
  });

  it("keeps polling while pending/interpreting and under the limit", () => {
    expect(nextPollStep({ ok: true, status: 200, data: detail({ status: "interpreting" }) }, 10_000)).toEqual({ kind: "continue" });
    expect(nextPollStep({ ok: true, status: 200, data: detail({ status: "pending" }) }, 10_000)).toEqual({ kind: "continue" });
  });

  it("gives up after 60 s with a retryable timeout", () => {
    const step = nextPollStep({ ok: true, status: 200, data: detail({ status: "interpreting" }) }, POLL_MAX_MS);
    expect(step).toMatchObject({ kind: "settle", view: { kind: "failed", code: "POLL_TIMEOUT", canRetry: true } });
  });

  it("settles on failure, honouring the retry budget", () => {
    expect(nextPollStep({ ok: true, status: 200, data: detail({ status: "failed", failure_count: 1 }) }, 2_000)).toMatchObject({
      kind: "settle",
      view: { kind: "failed", canRetry: true },
    });
    expect(nextPollStep({ ok: true, status: 200, data: detail({ status: "failed", failure_count: 3 }) }, 2_000)).toMatchObject({
      kind: "settle",
      view: { kind: "failed", canRetry: false },
    });
  });

  it("settles on the support screen when the reading was blocked for safety", () => {
    expect(nextPollStep({ ok: true, status: 200, data: detail({ status: "blocked_safety" }) }, 2_000)).toMatchObject({
      kind: "settle",
      view: { kind: "crisis" },
    });
  });

  it("stops on 404 and tolerates transient network errors", () => {
    expect(nextPollStep(failure("NOT_FOUND", 404), 2_000)).toMatchObject({ kind: "settle", view: { kind: "failed", canRetry: false } });
    expect(nextPollStep(clientFailure("NETWORK_ERROR", 0), 2_000)).toEqual({ kind: "continue" });
    expect(nextPollStep(clientFailure("NETWORK_ERROR", 0), POLL_MAX_MS)).toMatchObject({
      kind: "settle",
      view: { kind: "failed", code: "POLL_TIMEOUT" },
    });
  });
});

describe("interpretation state: runner (auto start vs. user retry)", () => {
  function runnerDeps() {
    const keys: string[] = [];
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const d: InterpretDeps & { keys: string[]; release: () => void; hold: boolean } = {
      keys,
      release: () => release(),
      hold: false,
      interpret: async (key) => {
        keys.push(key);
        if (d.hold) await gate;
        return failure("AI_TIMEOUT", 504);
      },
      fetchReading: async () => ({ ok: true, status: 200, data: detail({ status: "interpreting" }) }),
      sleep: async () => {},
      now: () => 0,
      isActive: () => true,
    };
    return d;
  }

  it("opening a FAILED reading sends no interpret request", async () => {
    for (const failure_count of [0, 1, 2, 3]) {
      const d = runnerDeps();
      const runner = createInterpretRunner(detail({ status: "failed", failure_count }), d);
      expect(await runner.autoStart()).toBeNull();
      expect(d.keys).toEqual([]);
    }
  });

  it("clicking 'Thử lại' on a FAILED reading sends exactly one request, keyed on the next attempt", async () => {
    const d = runnerDeps();
    const runner = createInterpretRunner(detail({ status: "failed", failure_count: 1 }), d);
    await runner.autoStart();
    expect(d.keys).toEqual([]);
    expect(await runner.retry()).toMatchObject({ kind: "failed", code: "AI_TIMEOUT", canRetry: true });
    expect(d.keys).toEqual([interpretKey(READING_ID, 2)]);
  });

  it("ignores a double click while the retry is in flight", async () => {
    const d = runnerDeps();
    d.hold = true;
    const runner = createInterpretRunner(detail({ status: "failed", failure_count: 1 }), d);
    const first = runner.retry();
    expect(runner.isRunning()).toBe(true);
    expect(await runner.retry()).toBeNull();
    d.release();
    await first;
    expect(d.keys).toEqual([interpretKey(READING_ID, 2)]);
    expect(runner.isRunning()).toBe(false);
  });

  it("auto-starts a PENDING reading exactly once (StrictMode double effect)", async () => {
    const d = runnerDeps();
    const runner = createInterpretRunner(detail({ status: "pending", failure_count: 0 }), d);
    await Promise.all([runner.autoStart(), runner.autoStart()]);
    expect(d.keys).toEqual([interpretKey(READING_ID, 1)]);
  });

  it("never calls interpret for a COMPLETED reading on open (BR12)", async () => {
    const d = runnerDeps();
    expect(await createInterpretRunner(completed, d).autoStart()).toBeNull();
    expect(d.keys).toEqual([]);
  });
});
