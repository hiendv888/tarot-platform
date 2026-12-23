// Implements: FR-UI-005 — thông báo khi tạo reading thất bại: 400 → sửa câu hỏi; 429 → thông báo lượt (kèm số phút
// theo Retry-After); 503/mạng/timeout/khác → thử lại với cùng body.
import { describe, expect, it } from "vitest";
import type { ApiFailure } from "@/components/reading/api-client";
import { describeFailure } from "@/components/reading/failure-copy";

function failure(code: string, extra: Partial<ApiFailure> = {}): ApiFailure {
  return { ok: false, code, message: "", status: 0, details: null, retryAfterSec: null, ...extra };
}

describe("failure copy", () => {
  it("sends an invalid question back to the form and shows the server's message", () => {
    const copy = describeFailure(failure("VALIDATION_ERROR", { status: 400, message: "Câu hỏi tối đa 500 ký tự." }));
    expect(copy.action).toBe("edit");
    expect(copy.title).toBe("Câu hỏi chưa hợp lệ");
    expect(copy.detail).toBe("Câu hỏi tối đa 500 ký tự.");
  });

  it("explains the rate limit in whole minutes (rounded up)", () => {
    const copy = describeFailure(failure("RATE_LIMITED", { status: 429, retryAfterSec: 61 }));
    expect(copy.title).toBe("Bạn đã trải bài nhiều lần trong giờ qua");
    expect(copy.detail).toBe("Bạn có thể trải bài tiếp sau khoảng 2 phút.");
    expect(describeFailure(failure("RATE_LIMITED", { status: 429 })).detail).toBeNull();
  });

  it.each([
    ["DECK_UNAVAILABLE", "Bộ bài tạm thời chưa sẵn sàng"],
    ["NETWORK_ERROR", "Không kết nối được"],
    ["TIMEOUT", "Phản hồi đang chậm hơn thường lệ"],
    ["INVALID_RESPONSE", "Chưa rút được bài"],
    ["HTTP_ERROR", "Chưa rút được bài"],
    ["INTERNAL_ERROR", "Chưa rút được bài"],
  ])("offers a retry for %s", (code, title) => {
    const copy = describeFailure(failure(code));
    expect(copy.action).toBe("retry");
    expect(copy.title).toBe(title);
  });

  it("never shows raw server text except for validation details", () => {
    expect(describeFailure(failure("HTTP_ERROR", { message: "stack trace at line 3" })).detail).toBeNull();
  });
});
