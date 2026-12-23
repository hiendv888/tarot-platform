// Implements: FR-CONT-001, FR-CONT-002, FR-UI-001 — T-037: text cố định trên site không nhắc "AI chỉ diễn giải"
// hay "hệ thống/máy chủ rút bài", không còn ghi chú bản dịch chờ duyệt (INPUT 2026-12-23), vẫn giữ câu tham khảo (R3).
import { describe, expect, it } from "vitest";
import { cardsPage } from "@/lib/i18n/cards";
import { historyText } from "@/lib/i18n/history";
import { aboutPage, homePage } from "@/lib/i18n/pages";
import { readingSpreadText } from "@/lib/i18n/reading";
import { resultText } from "@/lib/i18n/result";
import { vi } from "@/lib/i18n/vi";

/** Gom mọi chuỗi (kể cả hàm template gọi với tham số mẫu) để quét như người dùng thấy. */
function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "function") return strings((value as (...a: unknown[]) => unknown)("X", "Y", []));
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

// /privacy không nằm trong danh sách: mục gửi tới OpenAI là công bố xử lý dữ liệu (FR-CONT-003, R5).
const publicCopy = strings([vi, homePage, aboutPage, cardsPage, readingSpreadText, resultText, historyText]).join("\n");

describe("site copy (T-037)", () => {
  it.each(["AI chỉ", "AI giúp diễn giải", "AI luận giải", "AI diễn giải", "hệ thống rút", "máy chủ rút", "bộ sinh số"])(
    "does not say %s",
    (phrase) => {
      expect(publicCopy.toLowerCase()).not.toContain(phrase.toLowerCase());
    },
  );

  it("does not mention a pending translation review on the about page", () => {
    expect(strings(aboutPage).join("\n")).not.toContain("đang chờ duyệt");
  });

  it("describes cards as arriving at random while the user focuses on the question", () => {
    expect(homePage.intro.paragraphs[1]).toContain("ngẫu nhiên");
    expect(vi.footer.intro).toContain("ngẫu nhiên");
  });

  it("keeps the reference-only disclaimer (R3)", () => {
    expect(vi.disclaimer).toContain("tham khảo");
    expect(aboutPage.disclaimer.title).toContain("tham khảo");
  });
});
