// Implements: FR-UI-008, FR-HIST-008 — trang kết quả render tới string (react-dom/server): mở reading FAILED hiện ngay
// thông báo lỗi + "Thử lại" (không ở trạng thái "Đang luận giải", không tự gọi interpret); hết lượt ⇒ thông báo giới hạn.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseReadingDetail, type ReadingDetail } from "@/components/reading/api-client";
import { InterpretationPanel } from "@/components/reading/interpretation-panel";
import { resultText } from "@/lib/i18n/result";
import { readingDto } from "@/tests/helpers/ui-fixtures";

function detail(overrides: Record<string, unknown> = {}): ReadingDetail {
  const parsed = parseReadingDetail(readingDto(overrides));
  if (!parsed) throw new Error("fixture invalid");
  return parsed;
}

describe("result page: FAILED reading on open", () => {
  it("shows the cards, the error and an enabled 'Thử lại' — not the interpreting state", () => {
    const html = renderToStaticMarkup(<InterpretationPanel reading={detail({ status: "failed", failure_count: 1 })} />);
    expect(html).toContain("Chàng Khờ");
    expect(html).toContain('data-testid="interpretation-error"');
    expect(html).toContain(resultText.failures.generic.title);
    expect(html).toMatch(/<button[^>]*data-testid="interpret-retry"[^>]*>/);
    expect(html).not.toMatch(/<button[^>]*data-testid="interpret-retry"[^>]*\sdisabled/);
    expect(html).not.toContain(resultText.status.interpreting);
  });

  it("shows the retry-limit message without a retry button once 3 attempts failed", () => {
    const html = renderToStaticMarkup(<InterpretationPanel reading={detail({ status: "failed", failure_count: 3 })} />);
    expect(html).toContain(resultText.failures.retryLimit.title);
    expect(html).not.toContain('data-testid="interpret-retry"');
    expect(html).toMatch(/<a[^>]*href="\/reading\/new"/);
  });
});
