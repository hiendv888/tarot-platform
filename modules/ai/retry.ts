// Implements: FR-READ-010, FR-READ-021
// Retry policy cho lời gọi LLM: tối đa 3 attempt (1 + 2 lần thử lại), backoff 500ms · 2^n + jitter 0–250ms,
// chỉ thử lại lỗi đánh dấu `retryable` (timeout, 429, 5xx, mạng, output không hợp lệ). Lỗi xác thực,
// request sai, refusal, incomplete ném ngay. `onAttempt` được await sau từng attempt để caller ghi
// một dòng ai_requests cho mỗi attempt (DESIGN §3b, R12).
import { randomInt } from "node:crypto";

export type AttemptReport<T> =
  | { attempt: number; ok: true; value: T }
  | { attempt: number; ok: false; error: unknown; willRetry: boolean; delayMs: number };

export type RetryOptions<T> = {
  maxAttempts?: number;
  baseMs?: number;
  jitterMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Số trong [0, 1) cho jitter; inject để test tất định. */
  random?: () => number;
  shouldRetry?: (error: unknown) => boolean;
  onAttempt?: (report: AttemptReport<T>) => void | Promise<void>;
};

export const RETRY_DEFAULTS = { maxAttempts: 3, baseMs: 500, jitterMs: 250 } as const;

const RANDOM_SCALE = 1_000_000;
const defaultRandom = () => randomInt(0, RANDOM_SCALE) / RANDOM_SCALE;
const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Lỗi nào mang cờ `retryable === true` (ProviderError, InvalidOutputError) thì thử lại được. */
export function isRetryable(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { retryable?: unknown }).retryable === true;
}

/** Độ trễ trước lần thử lại thứ `retryIndex` (0-based): base · 2^n + jitter. */
export function backoffDelay(retryIndex: number, baseMs: number, jitterMs: number, random: () => number): number {
  return baseMs * 2 ** retryIndex + Math.round(random() * jitterMs);
}

/**
 * Số attempt lớn nhất (1..`RETRY_DEFAULTS.maxAttempts`) mà mọi attempt chạy hết `timeoutMs` cộng backoff tệ nhất
 * (jitter tối đa) giữa chúng vẫn ≤ `budgetMs` (FR-READ-021: tổng thời gian chờ không vượt maxDuration của route).
 * Luôn ≥ 1 — caller phải bảo đảm một attempt đã vừa ngân sách (config chặn timeout lớn hơn ngân sách).
 */
export function attemptsWithin(budgetMs: number, timeoutMs: number): number {
  const { maxAttempts, baseMs, jitterMs } = RETRY_DEFAULTS;
  let attempts = 1;
  let worstCaseMs = timeoutMs;
  while (attempts < maxAttempts) {
    const next = worstCaseMs + backoffDelay(attempts - 1, baseMs, jitterMs, () => 1) + timeoutMs;
    if (next > budgetMs) break;
    worstCaseMs = next;
    attempts += 1;
  }
  return attempts;
}

export async function withRetry<T>(fn: (attempt: number) => Promise<T>, options: RetryOptions<T> = {}): Promise<T> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? RETRY_DEFAULTS.maxAttempts);
  const baseMs = options.baseMs ?? RETRY_DEFAULTS.baseMs;
  const jitterMs = options.jitterMs ?? RETRY_DEFAULTS.jitterMs;
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? defaultRandom;
  const shouldRetry = options.shouldRetry ?? isRetryable;

  for (let attempt = 1; ; attempt++) {
    let value: T;
    try {
      value = await fn(attempt);
    } catch (error) {
      const willRetry = attempt < maxAttempts && shouldRetry(error);
      const delayMs = willRetry ? backoffDelay(attempt - 1, baseMs, jitterMs, random) : 0;
      await options.onAttempt?.({ attempt, ok: false, error, willRetry, delayMs });
      if (!willRetry) throw error;
      await sleep(delayMs);
      continue;
    }
    await options.onAttempt?.({ attempt, ok: true, value });
    return value;
  }
}
