// Implements: FR-UI-005, FR-DRAW-005, FR-DRAW-006 — câu thông báo khi tạo reading thất bại, theo mã lỗi.
// Chỉ chi tiết validation của server được hiển thị (text); mọi lỗi khác dùng câu cố định, không lộ text nội bộ.
import { isRetryable, type ApiFailure } from "@/components/reading/api-client";
import { readingSpreadText } from "@/lib/i18n/reading";

const t = readingSpreadText.errors;

export type FailureCopy = {
  title: string;
  body: string;
  /** Dòng phụ: chi tiết validation của server, hoặc thời gian chờ khi bị giới hạn lượt. */
  detail: string | null;
  /** `edit`: quay về sửa câu hỏi (gửi lại cùng body vô ích); `retry`: gửi lại đúng body cũ. */
  action: "retry" | "edit";
};

export function describeFailure(failure: ApiFailure): FailureCopy {
  const action = isRetryable(failure) ? "retry" : "edit";
  switch (failure.code) {
    case "VALIDATION_ERROR":
      return { title: t.validation.title, body: t.validation.body, detail: failure.message.trim() || null, action };
    case "RATE_LIMITED":
      return {
        title: t.rateLimited.title,
        body: t.rateLimited.body,
        detail: failure.retryAfterSec ? t.rateLimited.retryIn(Math.max(1, Math.ceil(failure.retryAfterSec / 60))) : null,
        action,
      };
    case "DECK_UNAVAILABLE":
      return { ...t.deckUnavailable, detail: null, action };
    case "NETWORK_ERROR":
      return { ...t.network, detail: null, action };
    case "TIMEOUT":
      return { ...t.timeout, detail: null, action };
    default:
      return { ...t.generic, detail: null, action };
  }
}
