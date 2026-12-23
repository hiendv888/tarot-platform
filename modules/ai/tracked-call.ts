// Implements: FR-READ-010, FR-READ-016, FR-READ-021, FR-READ-022, FR-ANA-001
// Gọi provider qua withRetry (≤ 3 attempt hoặc `maxAttempts` của caller, backoff + jitter; caller có thể chặn thử lại thêm
// bằng `canRetry`, vd. hết thời gian trước deadline). MỖI attempt: giữ chỗ
// trước (dòng ai_requests STARTED + kiểm trần ngày, cost-guard) → gọi provider → cập nhật đúng dòng đó theo id thành SUCCEEDED/FAILED,
// kể cả attempt trả output sai (token đã tiêu vẫn được tính). Không lời gọi LLM nào không có dòng ai_requests.
// Kết quả là outcome tường minh để service quyết định trạng thái reading:
//   - attempt đầu bị từ chối giữ chỗ (quota/trần ngày) ⇒ { ok: false, error: lỗi trần, attempts: 0 } — chưa gọi LLM;
//   - attempt sau bị từ chối ⇒ dừng thử lại, lỗi cuối là lỗi provider của attempt trước;
//   - lỗi DB khi giữ chỗ attempt đầu ⇒ ném PersistFailedError (không gọi LLM khi không ghi được dòng).
import type { PrismaClient } from "@/generated/prisma/client";
import { AppError } from "@/lib/http/errors";
import { attemptErrorCode, finishAiAttempt, type AiAttemptStart } from "@/modules/analytics/ai-request-tracker";
import { isAiBudgetError, reserveAiAttempt, type AiLimits } from "./cost-guard";
import { isProviderError, ProviderError, type ProviderResult, type ProviderUsage } from "./provider";
import { isRetryable, withRetry } from "./retry";

/** Lỗi ghi DB trong luồng AI (ai_requests, persist kết quả). Không mang message gốc (có thể chứa dữ liệu, R5). */
export class PersistFailedError extends Error {
  constructor(cause: unknown) {
    super("AI persistence failed", { cause });
    this.name = "PersistFailedError";
  }
}

/**
 * Lỗi cuối của lời gọi AI → lỗi trả client (FR-READ-010): timeout → 504 AI_TIMEOUT; lỗi provider khác →
 * 502 AI_UNAVAILABLE; AppError (INVALID_OUTPUT, DECK_CONTENT_MISSING, TOKEN_BUDGET_EXCEEDED, trần ngày…) giữ nguyên.
 */
export function toClientError(error: unknown): unknown {
  if (isProviderError(error)) return new AppError(error.code === "AI_TIMEOUT" ? "AI_TIMEOUT" : "AI_UNAVAILABLE");
  return error;
}

export type TrackedCallBase = Omit<AiAttemptStart, "attempt">;

/** Trần áp cho từng attempt; `now` xác định ngày (giờ VN) dùng để đếm. */
export type TrackedCallBudget = { limits: AiLimits; now: Date };

export type TrackedCallOptions = {
  /** Số attempt tối đa; mặc định RETRY_DEFAULTS.maxAttempts (luận giải truyền trần theo ngân sách số lá). */
  maxAttempts?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  /**
   * Điều kiện thử lại thêm ngoài cờ `retryable`, nhận số attempt vừa lỗi (1-based). Luận giải dùng để chỉ thử lại khi
   * còn đủ thời gian trước deadline của ngân sách provider (attempt-deadline.ts, FR-READ-022).
   */
  canRetry?: (failedAttempt: number) => boolean;
};

export type TrackedOutcome<T> =
  | { ok: true; value: T; usage: ProviderUsage; latencyMs: number; attempts: number }
  | { ok: false; error: unknown; attempts: number };

/** Giữ chỗ cho attempt bị từ chối hoặc lỗi — dừng vòng thử lại, không phải lỗi của provider. */
class ReservationStop extends Error {
  constructor(readonly reason: unknown) {
    super("ai attempt reservation stopped");
    this.name = "ReservationStop";
  }
}

export async function callTracked<T>(
  db: PrismaClient,
  base: TrackedCallBase,
  budget: TrackedCallBudget,
  call: () => Promise<ProviderResult>,
  validate: (text: string) => T,
  options: TrackedCallOptions = {},
): Promise<TrackedOutcome<T>> {
  // withRetry gọi các attempt tuần tự — biến trạng thái dùng chung là đủ.
  let attempts = 0;
  let lastFailure: unknown;

  const attempt = async (n: number) => {
    let rowId: string;
    try {
      rowId = await reserveAiAttempt(db, { ...base, attempt: n }, budget.limits, budget.now);
    } catch (error) {
      throw new ReservationStop(error);
    }
    attempts = n;
    const startedAt = Date.now();
    let result: ProviderResult;
    try {
      result = await call();
    } catch (error) {
      // Lỗi lạ từ adapter được chuẩn hoá thành AI_UNAVAILABLE không thử lại — không mang message gốc ra ngoài.
      const failure = isProviderError(error) ? error : new ProviderError("AI_UNAVAILABLE", { retryable: false });
      const latencyMs = isProviderError(error) && error.latencyMs !== undefined ? error.latencyMs : Date.now() - startedAt;
      await finishAiAttempt(db, rowId, n, { usage: null, latencyMs, status: "FAILED", errorCode: attemptErrorCode(failure) });
      lastFailure = failure;
      throw failure;
    }
    let value: T;
    try {
      value = validate(result.text);
    } catch (error) {
      await finishAiAttempt(db, rowId, n, {
        usage: result.usage,
        latencyMs: result.latencyMs,
        status: "FAILED",
        errorCode: attemptErrorCode(error),
      });
      lastFailure = error;
      throw error;
    }
    await finishAiAttempt(db, rowId, n, { usage: result.usage, latencyMs: result.latencyMs, status: "SUCCEEDED" });
    return { value, usage: result.usage, latencyMs: result.latencyMs };
  };

  try {
    const out = await withRetry(attempt, {
      maxAttempts: options.maxAttempts,
      sleep: options.sleep,
      random: options.random,
      shouldRetry: (error) =>
        !(error instanceof ReservationStop) && isRetryable(error) && (options.canRetry?.(attempts) ?? true),
    });
    return { ok: true, ...out, attempts };
  } catch (error) {
    if (!(error instanceof ReservationStop)) return { ok: false, error, attempts };
    // Đã có attempt gọi provider: dừng thử lại, trả lỗi provider cuối cùng như khi hết lượt thử.
    if (attempts > 0) return { ok: false, error: lastFailure, attempts };
    if (isAiBudgetError(error.reason)) return { ok: false, error: error.reason, attempts: 0 };
    throw new PersistFailedError(error.reason);
  }
}
