// Implements: FR-SEC-003
// Mã lỗi API và message tiếng Việt chung. Message không bao giờ chứa dữ liệu người dùng hay chi tiết hạ tầng.
export const ERROR_CATALOG = {
  VALIDATION_ERROR: { status: 400, message: "Dữ liệu gửi lên không hợp lệ." },
  UNAUTHORIZED: { status: 401, message: "Cần xác thực." },
  CSRF_REJECTED: { status: 403, message: "Yêu cầu bị từ chối." },
  NOT_FOUND: { status: 404, message: "Không tìm thấy." },
  READING_NOT_COMPLETED: { status: 409, message: "Lần trải bài chưa có luận giải." },
  RETRY_LIMIT_REACHED: { status: 409, message: "Đã hết số lần thử lại cho lần trải bài này." },
  FOLLOW_UP_LIMIT_REACHED: { status: 409, message: "Bạn đã dùng hết lượt hỏi tiếp cho lần trải bài này." },
  CRISIS_DETECTED: {
    status: 422,
    message: "Có vẻ bạn đang trải qua điều rất khó khăn. Hãy liên hệ ngay người có thể hỗ trợ bạn.",
  },
  RATE_LIMITED: { status: 429, message: "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút." },
  AI_QUOTA_EXCEEDED: { status: 429, message: "Bạn đã dùng hết lượt luận giải hôm nay. Hãy quay lại vào ngày mai." },
  INTERNAL_ERROR: { status: 500, message: "Đã có lỗi xảy ra. Vui lòng thử lại." },
  AI_UNAVAILABLE: { status: 502, message: "Dịch vụ luận giải đang gián đoạn. Vui lòng thử lại." },
  INVALID_OUTPUT: { status: 502, message: "Luận giải chưa đạt yêu cầu. Vui lòng thử lại." },
  DECK_CONTENT_MISSING: { status: 502, message: "Thiếu dữ liệu lá bài để luận giải." },
  TOKEN_BUDGET_EXCEEDED: { status: 502, message: "Nội dung quá dài để luận giải." },
  SERVICE_UNAVAILABLE: { status: 503, message: "Dịch vụ tạm thời không khả dụng." },
  DECK_UNAVAILABLE: { status: 503, message: "Bộ bài đang được bảo trì. Vui lòng quay lại sau." },
  AI_NOT_CONFIGURED: { status: 503, message: "Tính năng luận giải chưa sẵn sàng." },
  AI_DAILY_CAP_REACHED: {
    status: 503,
    message: "Hệ thống đã đạt giới hạn luận giải hôm nay. Vui lòng quay lại vào ngày mai.",
  },
  AI_TIMEOUT: { status: 504, message: "Luận giải mất quá nhiều thời gian. Vui lòng thử lại." },
} as const;

export type ErrorCode = keyof typeof ERROR_CATALOG;

export type ErrorDetails = Record<string, unknown> & { retryAfterSec?: number };

export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    readonly details?: ErrorDetails,
    message?: string,
  ) {
    super(message ?? ERROR_CATALOG[code].message);
    this.name = "AppError";
    this.status = ERROR_CATALOG[code].status;
  }
}

export const isAppError = (e: unknown): e is AppError => e instanceof AppError;
