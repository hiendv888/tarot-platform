// Implements: FR-HIST-007, FR-HIST-009, FR-SEC-005, FR-SEC-007 — render lịch sử tới string: mục (ngày giờ VN, chủ đề,
// spread, lá + "Ngược", trạng thái, trích câu hỏi, link chi tiết, nút xoá), trạng thái rỗng + CTA, "Tải thêm",
// mục "Dữ liệu của tôi"; câu hỏi chứa HTML hiện dạng text.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HistoryEmpty, HistoryItemView, HistoryList } from "@/components/history/history-list";
import { parseReadingListPage, type ReadingListItem } from "@/components/reading/api-client";
import { READING_ID, listItemDto } from "@/tests/helpers/reading-fixtures";

const noop = () => {};

function listItem(overrides: Record<string, unknown> = {}): ReadingListItem {
  const page = parseReadingListPage({ readings: [listItemDto(overrides)], next_cursor: null });
  if (!page) throw new Error("fixture invalid");
  return page.readings[0];
}

describe("history item", () => {
  const html = renderToStaticMarkup(<HistoryItemView item={listItem({ status: "completed" })} onDelete={noop} />);

  it("shows date-time (VN), topic, spread, status and a link to the detail page", () => {
    expect(html).toContain("23/12/2026 15:00");
    expect(html).toContain('dateTime="2026-12-23T08:00:00.000Z"');
    expect(html).toContain("Công việc");
    expect(html).toContain("Ba lá");
    expect(html).toContain("Đã luận giải");
    expect(html).toContain(`href="/history/${READING_ID}"`);
  });

  it("shows card thumbnails and marks reversed cards", () => {
    expect(html).toContain("/tarot/cards/thumbs/death.webp");
    expect(html).toContain("Ngược");
    expect(html).toMatch(/rotate-180/);
  });

  it("shows the question excerpt as text and offers a delete button", () => {
    const xss = renderToStaticMarkup(
      <HistoryItemView item={listItem({ question: '<img src=x onerror=alert(1)> ' + "x".repeat(100) })} onDelete={noop} />,
    );
    expect(xss).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(xss).not.toMatch(/<img[^>]*onerror/);
    expect(html).toMatch(/<button[^>]*>[^<]*Xoá/);
  });
});

describe("history empty state", () => {
  it("invites the user to start a reading", () => {
    const html = renderToStaticMarkup(<HistoryEmpty />);
    expect(html).toContain("Bạn chưa có lần trải bài nào");
    expect(html).toMatch(/<a[^>]*href="\/reading\/new"[^>]*>[^<]*Bắt đầu trải bài/);
  });
});

describe("history list", () => {
  it("renders the first page, a 'Tải thêm' button when there is a next cursor, and the data section", () => {
    const html = renderToStaticMarkup(
      <HistoryList initialPage={{ readings: [listItem()], next_cursor: "c1" }} hasSession />,
    );
    expect(html).toContain(`href="/history/${READING_ID}"`);
    expect(html).toMatch(/<button[^>]*>[^<]*Tải thêm/);
    expect(html).toContain("Dữ liệu của tôi");
    expect(html).toMatch(/Xoá toàn bộ dữ liệu/);
    expect(html).toContain("Tất cả chủ đề");
    expect(html).toContain("Mới nhất");
  });

  it("shows the empty state and no data section without a session", () => {
    const html = renderToStaticMarkup(<HistoryList initialPage={{ readings: [], next_cursor: null }} hasSession={false} />);
    expect(html).toContain("Bạn chưa có lần trải bài nào");
    expect(html).not.toContain("Tải thêm");
    expect(html).not.toContain("Xoá toàn bộ dữ liệu");
  });
});
