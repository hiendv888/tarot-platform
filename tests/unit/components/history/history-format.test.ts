// Implements: FR-HIST-007, FR-HIST-009, FR-SEC-005 — định dạng mục lịch sử (ngày giờ theo Asia/Ho_Chi_Minh, trích
// câu hỏi 80 ký tự, nhãn), trạng thái danh sách (gộp trang, bỏ mục đã xoá) và xác nhận "XOA" khi xoá toàn bộ.
import { describe, expect, it } from "vitest";
import {
  DELETE_ALL_CONFIRM_TEXT,
  QUESTION_EXCERPT_MAX,
  appendPage,
  canConfirmDeleteAll,
  formatReadingDateTime,
  historyQueryString,
  questionExcerpt,
  removeReading,
  statusLabel,
} from "@/components/history/history-format";

describe("history format", () => {
  it("formats date-time in Vietnam time (UTC+7), not the runtime timezone", () => {
    expect(formatReadingDateTime("2026-12-23T08:05:00.000Z")).toBe("23/12/2026 15:05");
    // 17:30 UTC đã là ngày hôm sau ở Việt Nam.
    expect(formatReadingDateTime("2026-12-23T17:30:00.000Z")).toBe("24/12/2026 00:30");
    expect(formatReadingDateTime("2026-01-01T00:00:00.000Z")).toBe("01/01/2026 07:00");
  });

  it("returns an empty string for an invalid date instead of 'Invalid Date'", () => {
    expect(formatReadingDateTime("not-a-date")).toBe("");
  });

  it("keeps a question of at most 80 characters intact", () => {
    const q = "a".repeat(QUESTION_EXCERPT_MAX);
    expect(QUESTION_EXCERPT_MAX).toBe(80);
    expect(questionExcerpt(q)).toBe(q);
  });

  it("cuts a longer question to 80 characters including the ellipsis", () => {
    const out = questionExcerpt("b".repeat(200));
    expect(Array.from(out)).toHaveLength(80);
    expect(out.endsWith("…")).toBe(true);
  });

  it("counts code points, so Vietnamese and emoji are never split", () => {
    const q = "Tình yêu 💜 ".repeat(20);
    const out = questionExcerpt(q);
    expect(Array.from(out).length).toBeLessThanOrEqual(80);
    expect(out).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it("collapses line breaks and repeated spaces", () => {
    expect(questionExcerpt("  Công việc\n\n tháng   này?  ")).toBe("Công việc tháng này?");
  });

  it("labels every reading status in Vietnamese", () => {
    expect(statusLabel("completed")).toBe("Đã luận giải");
    expect(statusLabel("pending")).toBe("Chưa luận giải");
    expect(statusLabel("interpreting")).toBe("Đang luận giải");
    expect(statusLabel("failed")).toBe("Luận giải lỗi");
    expect(statusLabel("blocked_safety")).toBe("Đã dừng");
  });

  it("builds the list query from filter, order and cursor only (never the question — R5)", () => {
    expect(historyQueryString({ topic: null, order: "desc", cursor: null })).toBe("limit=20&order=desc");
    expect(historyQueryString({ topic: "love", order: "asc", cursor: "abc=" })).toBe("limit=20&order=asc&topic=love&cursor=abc%3D");
  });
});

describe("history list state", () => {
  const item = (id: string) => ({ id });

  it("appends the next page without duplicating items already shown", () => {
    expect(appendPage([item("a"), item("b")], [item("b"), item("c")]).map((i) => i.id)).toEqual(["a", "b", "c"]);
  });

  it("removes a deleted reading from the list", () => {
    expect(removeReading([item("a"), item("b")], "a").map((i) => i.id)).toEqual(["b"]);
  });

  it("requires typing exactly XOA to delete all data", () => {
    expect(DELETE_ALL_CONFIRM_TEXT).toBe("XOA");
    expect(canConfirmDeleteAll("XOA")).toBe(true);
    expect(canConfirmDeleteAll("  XOA ")).toBe(true);
    expect(canConfirmDeleteAll("xoa")).toBe(false);
    expect(canConfirmDeleteAll("XÓA")).toBe(false);
    expect(canConfirmDeleteAll("")).toBe(false);
  });
});
