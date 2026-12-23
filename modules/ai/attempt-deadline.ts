// Implements: FR-READ-021, FR-READ-022 — attempt luận giải theo deadline của ngân sách provider (review fix 2026-12-23).
// Deadline = lúc bắt đầu gọi provider + ngân sách provider của route (INTERPRET_PROVIDER_BUDGET_MS). Mỗi attempt nhận
// timeout = min(timeout của bậc, thời gian còn lại tới deadline) tính ngay lúc attempt bắt đầu (sau backoff); chỉ thử lại
// khi sau backoff tệ nhất còn ≥ MIN_RETRY_ATTEMPT_MS. Vì vậy tổng attempts × timeout + backoff không bao giờ vượt ngân
// sách provider, kể cả khi bậc 7–10 lá (timeout 110 s) có attempt thứ hai.
import { backoffDelay, RETRY_DEFAULTS } from "./retry";

/**
 * Thời gian tối thiểu phải còn sau backoff tệ nhất để đáng chạy thêm một attempt: ít hơn mức này thì attempt gần như
 * chắc chắn timeout (Ngã rẽ 5 lá đo thật 30 s) mà vẫn tốn một lượt quota.
 */
export const MIN_RETRY_ATTEMPT_MS = 30_000;

/** Đồng hồ đơn điệu tính bằng ms; inject trong test để tất định. */
export type Clock = () => number;

export const monotonicClock: Clock = () => performance.now();

export type AttemptDeadline = {
  /** Timeout cho attempt sắp chạy: min(timeout của bậc, thời gian còn lại tới deadline), tối thiểu 1 ms. */
  timeoutForNextAttempt(): number;
  /** Có được thử lại sau attempt `failedAttempt` (1-based) không: còn ≥ MIN_RETRY_ATTEMPT_MS sau backoff tệ nhất. */
  canRetryAfter(failedAttempt: number): boolean;
};

export function attemptDeadline(tierTimeoutMs: number, providerBudgetMs: number, clock: Clock): AttemptDeadline {
  const deadline = clock() + providerBudgetMs;
  const remaining = () => deadline - clock();
  return {
    timeoutForNextAttempt: () => Math.max(1, Math.min(tierTimeoutMs, Math.floor(remaining()))),
    canRetryAfter: (failedAttempt) => {
      const worstBackoff = backoffDelay(failedAttempt - 1, RETRY_DEFAULTS.baseMs, RETRY_DEFAULTS.jitterMs, () => 1);
      return remaining() - worstBackoff >= MIN_RETRY_ATTEMPT_MS;
    },
  };
}
