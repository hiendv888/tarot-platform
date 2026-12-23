// Implements: FR-UI-013 — trạng thái thuần của khối đánh giá luận giải (không React, test được):
// - lựa chọn đang gửi được đánh dấu ngay (aria-pressed), lần bấm thứ hai khi đang gửi không sinh request;
// - bấm lại lựa chọn đã lưu không gửi lại; đổi lựa chọn sau khi đã lưu thì gửi;
// - lưu xong ⇒ cảm ơn; lỗi ⇒ quay về lựa chọn đã lưu gần nhất và hiện thông báo theo mã lỗi.
import type { ApiFailure, ApiResult } from "@/components/reading/api-client";
import type { FeedbackRating } from "@/components/reading/feedback-client";
import { feedbackText as t } from "@/lib/i18n/feedback";

export type FeedbackStatus = "idle" | "sending" | "thanked" | "error";

export type FeedbackState = {
  /** Lựa chọn server đã xác nhận (ban đầu là `feedback` của reading). */
  saved: FeedbackRating | null;
  /** Lựa chọn đang gửi. */
  pending: FeedbackRating | null;
  status: FeedbackStatus;
  failure: ApiFailure | null;
};

export type FeedbackStep = { state: FeedbackState; request: FeedbackRating | null };

export function initialFeedbackState(initial: FeedbackRating | null): FeedbackState {
  return { saved: initial, pending: null, status: "idle", failure: null };
}

/** Lựa chọn hiển thị là đang bấm: lựa chọn đang gửi, nếu không thì lựa chọn đã lưu. */
export function selectedRating(state: FeedbackState): FeedbackRating | null {
  return state.pending ?? state.saved;
}

export function startFeedback(state: FeedbackState, rating: FeedbackRating): FeedbackStep {
  if (state.status === "sending") return { state, request: null };
  if (rating === state.saved) {
    const cleared = state.status === "error" ? { ...state, status: "idle" as const, failure: null } : state;
    return { state: cleared, request: null };
  }
  return { state: { ...state, pending: rating, status: "sending", failure: null }, request: rating };
}

export function finishFeedback(state: FeedbackState, result: ApiResult<FeedbackRating>): FeedbackState {
  if (result.ok) return { saved: result.data, pending: null, status: "thanked", failure: null };
  return { ...state, pending: null, status: "error", failure: result };
}

export function feedbackFailureCopy(failure: ApiFailure): string {
  switch (failure.code) {
    case "RATE_LIMITED":
      return t.failures.rateLimited;
    case "READING_NOT_COMPLETED":
      return t.failures.notCompleted;
    case "NOT_FOUND":
      return t.failures.notFound;
    default:
      return t.failures.generic;
  }
}

/** Nội dung vùng thông báo (aria-live): đang gửi / cảm ơn / lỗi; rỗng khi chưa làm gì. */
export function feedbackStatusText(state: FeedbackState): string {
  switch (state.status) {
    case "sending":
      return t.sending;
    case "thanked":
      return t.thanks;
    case "error":
      return state.failure ? feedbackFailureCopy(state.failure) : t.failures.generic;
    default:
      return "";
  }
}
