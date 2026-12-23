// Implements: FR-UI-013, FR-ANA-003 — client gọi API đánh giá luận giải từ trình duyệt.
// Body dựng tường minh từ một trường `{ rating }`: user, prompt_version, model do server lấy từ session + reading (R9).
// Dùng `apiRequest` chung: fetch same-origin, timeout tường minh, envelope lỗi có kiểu, không bao giờ ném; 200 sai
// hình dạng ⇒ INVALID_RESPONSE (fail closed). Không log gì.
import { apiRequest, readingPath, type ApiClientOptions, type ApiResult } from "@/components/reading/api-client";

export const FEEDBACK_RATINGS = ["up", "down"] as const;
export type FeedbackRating = (typeof FEEDBACK_RATINGS)[number];

export function isFeedbackRating(value: unknown): value is FeedbackRating {
  return value === "up" || value === "down";
}

export function feedbackPath(id: string): string {
  return `${readingPath(id)}/feedback`;
}

/**
 * Gửi (hoặc đổi) đánh giá của reading. 200 ⇒ lựa chọn server đã lưu; 404 không phải của mình / không tồn tại; 409
 * `READING_NOT_COMPLETED`; 429 `RATE_LIMITED`.
 */
export async function sendFeedback(
  id: string,
  rating: FeedbackRating,
  options: ApiClientOptions = {},
): Promise<ApiResult<FeedbackRating>> {
  const payload = { rating: rating === "down" ? "down" : "up" };
  return apiRequest(feedbackPath(id), { method: "POST", body: payload }, parseFeedbackResponse, options);
}

/** `{ rating }` của 200; sai kiểu ⇒ `null`. */
export function parseFeedbackResponse(json: unknown): FeedbackRating | null {
  if (typeof json !== "object" || json === null || Array.isArray(json)) return null;
  const { rating } = json as Record<string, unknown>;
  return isFeedbackRating(rating) ? rating : null;
}

/**
 * Đánh giá hiện tại trong ReadingDto phẳng của `GET /api/v1/readings/{id}` (trường `feedback`); thiếu hoặc sai ⇒
 * `null` (coi như chưa đánh giá). Dùng khi nối vào `parseReadingDetail`.
 */
export function feedbackFromReading(json: unknown): FeedbackRating | null {
  if (typeof json !== "object" || json === null || Array.isArray(json)) return null;
  const { feedback } = json as Record<string, unknown>;
  return isFeedbackRating(feedback) ? feedback : null;
}
