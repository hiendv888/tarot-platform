// Implements: FR-READ-010, FR-ANA-001
// Gọi provider qua withRetry (≤ 3 attempt, backoff + jitter) và ghi một dòng ai_requests sau MỖI attempt,
// kể cả attempt trả output sai (token đã tiêu vẫn được tính). Kết quả là outcome tường minh để service
// quyết định trạng thái reading; chỉ lỗi ghi DB (hạ tầng) mới được ném ra dưới dạng PersistFailedError.
import type { PrismaClient } from "@/generated/prisma/client";
import { AppError } from "@/lib/http/errors";
import { attemptErrorCode, recordAiAttempt, type AiAttemptRecord } from "@/modules/analytics/ai-request-tracker";
import { isProviderError, ProviderError, type ProviderResult, type ProviderUsage } from "./provider";
import { withRetry } from "./retry";

/** Lỗi ghi DB trong luồng AI (ai_requests, persist kết quả). Không mang message gốc (có thể chứa dữ liệu, R5). */
export class PersistFailedError extends Error {
  constructor(cause: unknown) {
    super("AI persistence failed", { cause });
    this.name = "PersistFailedError";
  }
}

/**
 * Lỗi cuối của lời gọi AI → lỗi trả client (FR-READ-010): timeout → 504 AI_TIMEOUT; lỗi provider khác →
 * 502 AI_UNAVAILABLE; AppError (INVALID_OUTPUT, DECK_CONTENT_MISSING, TOKEN_BUDGET_EXCEEDED…) giữ nguyên.
 */
export function toClientError(error: unknown): unknown {
  if (isProviderError(error)) return new AppError(error.code === "AI_TIMEOUT" ? "AI_TIMEOUT" : "AI_UNAVAILABLE");
  return error;
}

export type TrackedCallBase =Omit<AiAttemptRecord, "attempt" | "usage" | "latencyMs" | "status" | "errorCode">;

export type TrackedCallOptions = {
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
};

export type TrackedOutcome<T> =
  | { ok: true; value: T; usage: ProviderUsage; latencyMs: number; attempts: number }
  | { ok: false; error: unknown; attempts: number };

export async function callTracked<T>(
  db: PrismaClient,
  base: TrackedCallBase,
  call: () => Promise<ProviderResult>,
  validate: (text: string) => T,
  options: TrackedCallOptions = {},
): Promise<TrackedOutcome<T>> {
  // withRetry gọi onAttempt ngay sau attempt tương ứng, tuần tự — một biến trạng thái là đủ.
  let current: { usage: ProviderUsage | null; latencyMs: number } = { usage: null, latencyMs: 0 };
  let attempts = 0;

  const attempt = async () => {
    const startedAt = Date.now();
    current = { usage: null, latencyMs: 0 };
    let result: ProviderResult;
    try {
      result = await call();
    } catch (error) {
      current.latencyMs = isProviderError(error) && error.latencyMs !== undefined ? error.latencyMs : Date.now() - startedAt;
      // Lỗi lạ từ adapter được chuẩn hoá thành AI_UNAVAILABLE không thử lại — không mang message gốc ra ngoài.
      throw isProviderError(error) ? error : new ProviderError("AI_UNAVAILABLE", { retryable: false });
    }
    current = { usage: result.usage, latencyMs: result.latencyMs };
    return { value: validate(result.text), usage: result.usage, latencyMs: result.latencyMs };
  };

  try {
    const out = await withRetry(attempt, {
      sleep: options.sleep,
      random: options.random,
      onAttempt: async (report) => {
        attempts = report.attempt;
        try {
          await recordAiAttempt(db, {
            ...base,
            attempt: report.attempt,
            usage: current.usage,
            latencyMs: current.latencyMs,
            status: report.ok ? "SUCCEEDED" : "FAILED",
            errorCode: report.ok ? null : attemptErrorCode(report.error),
          });
        } catch (error) {
          throw new PersistFailedError(error);
        }
      },
    });
    return { ok: true, ...out, attempts };
  } catch (error) {
    if (error instanceof PersistFailedError) throw error;
    return { ok: false, error, attempts };
  }
}
