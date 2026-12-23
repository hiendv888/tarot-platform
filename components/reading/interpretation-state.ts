// Implements: FR-UI-008, FR-HIST-008, FR-UI-011, FR-READ-011 — logic thuần của phần luận giải trên trang kết quả:
// khi nào tự gọi interpret (chỉ PENDING/INTERPRETING; FAILED chỉ gọi khi người dùng bấm "Thử lại" — mở trang không
// tiêu lượt thất bại nào, R6; COMPLETED không bao giờ gọi, BR12), khoá idempotency theo lần thử, ánh xạ lỗi API →
// trạng thái hiển thị, và quyết định poll sau 202 (2 s, tối đa 60 s). Không có React ở đây để test được bằng node.
import {
  crisisResourcesFrom,
  type ApiFailure,
  type ApiResult,
  type Interpretation,
  type InterpretOutcome,
  type ReadingDetail,
  type SupportLink,
} from "@/components/reading/api-client";
import { resultText } from "@/lib/i18n/result";

/** Số lần interpret thất bại tối đa cho một reading (FR-READ-011); vượt ⇒ 409 RETRY_LIMIT_REACHED. */
export const MAX_INTERPRET_FAILURES = 3;
export const POLL_INTERVAL_MS = 2_000;
export const POLL_MAX_MS = 130_000;

export type InterpretView =
  | { kind: "loading" }
  | { kind: "ready"; interpretation: Interpretation }
  | { kind: "failed"; code: string; canRetry: boolean; retryAfterSec: number | null }
  /** 503 AI_NOT_CONFIGURED: lá vẫn hiển thị, luận giải tạm chưa có. */
  | { kind: "unavailable" }
  /** 422 CRISIS_DETECTED hoặc reading BLOCKED_SAFETY: chỉ màn hình hỗ trợ, không lá bài (FR-UI-011). */
  | { kind: "crisis"; resources: SupportLink[] };

export type PollStep = { kind: "continue" } | { kind: "settle"; view: InterpretView };

/** Lỗi mà gọi lại interpret (dù với khoá mới) không thể thành công ngay. */
const TERMINAL_CODES: ReadonlySet<string> = new Set([
  "RETRY_LIMIT_REACHED",
  "AI_QUOTA_EXCEEDED",
  "AI_DAILY_CAP_REACHED",
  "NOT_FOUND",
  "VALIDATION_ERROR",
]);

function hasRetriesLeft(reading: ReadingDetail): boolean {
  return reading.failure_count < MAX_INTERPRET_FAILURES;
}

/**
 * Mở trang tự gọi interpret chỉ khi reading chưa có kết quả và chưa thất bại: PENDING (gọi lần đầu) hoặc INTERPRETING
 * (request khác đang chạy — gọi lại cùng khoá nhận 202 rồi poll). FAILED chờ người dùng bấm "Thử lại": mỗi lần mở
 * `/history/{id}` không được tự đốt lượt thất bại của reading (R6, FR-HIST-008).
 */
export function shouldAutoInterpret(reading: Pick<ReadingDetail, "status">): boolean {
  return reading.status === "pending" || reading.status === "interpreting";
}

export function initialInterpretView(reading: ReadingDetail): InterpretView {
  if (reading.status === "completed" && reading.interpretation) {
    return { kind: "ready", interpretation: reading.interpretation };
  }
  if (reading.status === "blocked_safety") return { kind: "crisis", resources: crisisResourcesFrom(null) };
  if (shouldAutoInterpret(reading)) return { kind: "loading" };
  return hasRetriesLeft(reading)
    ? { kind: "failed", code: "INTERPRET_FAILED", canRetry: true, retryAfterSec: null }
    : { kind: "failed", code: "RETRY_LIMIT_REACHED", canRetry: false, retryAfterSec: null };
}

/** Một khoá cho mỗi lần thử của một reading: tải lại trang ở cùng lần thử dùng lại đúng khoá đó. */
export function interpretKey(readingId: string, attempt: number): string {
  return `interpret:${readingId}:${attempt}`;
}

export function viewFromFailure(failure: ApiFailure): InterpretView {
  if (failure.code === "CRISIS_DETECTED") return { kind: "crisis", resources: crisisResourcesFrom(failure.details) };
  if (failure.code === "AI_NOT_CONFIGURED") return { kind: "unavailable" };
  return {
    kind: "failed",
    code: failure.code,
    canRetry: !TERMINAL_CODES.has(failure.code),
    retryAfterSec: failure.retryAfterSec,
  };
}

/** Trạng thái tiếp theo sau một lần poll `GET /readings/{id}`; `elapsedMs` tính từ lúc nhận 202. */
export function nextPollStep(result: ApiResult<ReadingDetail>, elapsedMs: number): PollStep {
  const timedOut = elapsedMs >= POLL_MAX_MS;
  const timeout: PollStep = {
    kind: "settle",
    view: { kind: "failed", code: "POLL_TIMEOUT", canRetry: true, retryAfterSec: null },
  };
  if (!result.ok) {
    if (result.code === "NOT_FOUND") return { kind: "settle", view: viewFromFailure(result) };
    // Lỗi mạng/tạm thời khi poll: tiếp tục tới hạn 60 s.
    return timedOut ? timeout : { kind: "continue" };
  }
  const reading = result.data;
  switch (reading.status) {
    case "completed":
      return reading.interpretation
        ? { kind: "settle", view: { kind: "ready", interpretation: reading.interpretation } }
        : timeout;
    case "blocked_safety":
      return { kind: "settle", view: { kind: "crisis", resources: crisisResourcesFrom(null) } };
    case "failed":
      return {
        kind: "settle",
        view: {
          kind: "failed",
          code: hasRetriesLeft(reading) ? "INTERPRET_FAILED" : "RETRY_LIMIT_REACHED",
          canRetry: hasRetriesLeft(reading),
          retryAfterSec: null,
        },
      };
    default:
      return timedOut ? timeout : { kind: "continue" };
  }
}

/** Phụ thuộc của `runInterpretation` — inject để test không cần mạng hay đồng hồ thật. */
export type InterpretDeps = {
  interpret: (idempotencyKey: string) => Promise<ApiResult<InterpretOutcome>>;
  fetchReading: () => Promise<ApiResult<ReadingDetail>>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  /** `false` khi trang đã rời đi: dừng poll, không trả trạng thái nữa. */
  isActive: () => boolean;
};

/**
 * Một lần luận giải: gọi interpret; 202 ⇒ poll `GET /readings/{id}` mỗi 2 s, tối đa 60 s. Trả trạng thái cuối để
 * hiển thị, hoặc `null` nếu trang không còn hoạt động. Không ném: lỗi API đã là giá trị trong `ApiResult`.
 */
export async function runInterpretation(idempotencyKey: string, deps: InterpretDeps): Promise<InterpretView | null> {
  const result = await deps.interpret(idempotencyKey);
  if (!deps.isActive()) return null;
  if (!result.ok) return viewFromFailure(result);
  if (result.data.kind === "completed") return { kind: "ready", interpretation: result.data.interpretation };
  const startedAt = deps.now();
  for (;;) {
    await deps.sleep(POLL_INTERVAL_MS);
    if (!deps.isActive()) return null;
    const step = nextPollStep(await deps.fetchReading(), deps.now() - startedAt);
    if (step.kind === "settle") return deps.isActive() ? step.view : null;
  }
}

/** Điều phối lời gọi interpret của một trang kết quả — tách khỏi React để test được "mở trang" và "bấm Thử lại". */
export type InterpretRunner = {
  /** Khi trang mở: chỉ chạy nếu `shouldAutoInterpret`, và chỉ một lần (effect chạy đúp ở StrictMode không gọi lại). */
  autoStart: () => Promise<InterpretView | null>;
  /** "Thử lại" do người dùng bấm: một request cho mỗi lần bấm; bấm trong lúc đang chạy ⇒ `null`, không request. */
  retry: () => Promise<InterpretView | null>;
  isRunning: () => boolean;
};

export function createInterpretRunner(
  reading: Pick<ReadingDetail, "id" | "status" | "failure_count">,
  deps: InterpretDeps,
): InterpretRunner {
  // Lần thử tiếp theo = số lần thất bại server đã ghi + 1: tải lại trang ở cùng lần thử dùng lại đúng khoá.
  let attempt = reading.failure_count;
  let running = false;
  let autoStarted = false;

  async function run(): Promise<InterpretView | null> {
    if (running) return null;
    running = true;
    attempt += 1;
    try {
      return await runInterpretation(interpretKey(reading.id, attempt), deps);
    } finally {
      running = false;
    }
  }

  return {
    autoStart: async () => {
      if (autoStarted || !shouldAutoInterpret(reading)) return null;
      autoStarted = true;
      return run();
    },
    retry: run,
    isRunning: () => running,
  };
}

export type FailureCopy = { title: string; body: string; detail: string | null };

/** Câu hiển thị theo mã lỗi — cố định, không bao giờ dùng message thô của server. */
export function interpretFailureCopy(view: InterpretView): FailureCopy {
  const f = resultText.failures;
  if (view.kind === "unavailable") return { ...f.unavailable, detail: null };
  if (view.kind !== "failed") return { ...f.generic, detail: null };
  switch (view.code) {
    case "RATE_LIMITED":
      return {
        ...f.rateLimited,
        detail: view.retryAfterSec ? f.rateLimited.retryIn(Math.max(1, Math.ceil(view.retryAfterSec / 60))) : null,
      };
    case "AI_QUOTA_EXCEEDED":
      return { ...f.quotaExceeded, detail: null };
    case "AI_DAILY_CAP_REACHED":
      return { ...f.dailyCap, detail: null };
    case "RETRY_LIMIT_REACHED":
      return { ...f.retryLimit, detail: null };
    case "NOT_FOUND":
      return { ...f.notFound, detail: null };
    case "POLL_TIMEOUT":
      return { ...f.pollTimeout, detail: null };
    case "AI_AUTH_ERROR":
      return { ...f.authError, detail: null };
    default:
      return { ...f.generic, detail: null };
  }
}
