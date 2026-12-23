// Implements: FR-UI-010, FR-READ-012, FR-SEC-007 — render ô hỏi tiếp tới string: bubble text, disclaimer dưới mỗi câu
// trả lời, số lượt còn lại, bộ đếm n/500, ẩn ô nhập khi hết lượt; nội dung chứa HTML hiện dạng text.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseReadingDetail, type ChatMessage } from "@/components/reading/api-client";
import { FollowUpChat } from "@/components/reading/follow-up-chat";
import { InterpretationPanel } from "@/components/reading/interpretation-panel";
import { vi } from "@/lib/i18n/vi";
import { READING_ID, completedReadingDto, readingDto } from "@/tests/helpers/reading-fixtures";

const at = "2026-12-23T08:00:00.000Z";
const msg = (id: string, role: "user" | "assistant", content: string): ChatMessage => ({ id, role, content, created_at: at });
const base = [msg("q0", "user", "Câu hỏi gốc ẩn"), msg("a0", "assistant", "Tóm tắt gốc ẩn")];

function count(html: string, needle: string): number {
  return html.split(needle).length - 1;
}

describe("follow-up chat render", () => {
  it("shows follow-up bubbles as text, a disclaimer under each answer, the remaining count and the counter", () => {
    const html = renderToStaticMarkup(
      <FollowUpChat
        readingId={READING_ID}
        initialMessages={[
          ...base,
          msg("u1", "user", "Câu hỏi tiếp <img src=x onerror=alert(1)>"),
          msg("a1", "assistant", "Trả lời một"),
          msg("u2", "user", "Câu hỏi tiếp hai"),
          msg("a2", "assistant", "Trả lời hai"),
        ]}
      />,
    );
    expect(html).toContain("Hỏi tiếp");
    expect(html).not.toContain("Câu hỏi gốc ẩn");
    expect(html).not.toContain("Tóm tắt gốc ẩn");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).not.toMatch(/<img[^>]*onerror/);
    expect(html.indexOf("Trả lời một")).toBeLessThan(html.indexOf("Câu hỏi tiếp hai"));
    expect(count(html, vi.disclaimer)).toBe(2);
    expect(html).toContain("Còn 3/5 lượt hỏi tiếp");
    expect(html).toMatch(/<textarea[^>]*maxLength="500"/);
    expect(html).toContain("0/500");
  });

  it("hides the input and explains the limit after 5 answers", () => {
    const five = Array.from({ length: 5 }, (_, i) => [msg(`u${i}`, "user", `Hỏi ${i}`), msg(`a${i}`, "assistant", `Đáp ${i}`)]).flat();
    const html = renderToStaticMarkup(<FollowUpChat readingId={READING_ID} initialMessages={[...base, ...five]} />);
    expect(html).not.toContain("<textarea");
    expect(html).toContain("Bạn đã dùng hết 5 lượt hỏi tiếp cho lần trải bài này.");
  });

  it("appears on the result page only once the reading is completed, after every section (FR-UI-007)", () => {
    const completed = parseReadingDetail(completedReadingDto());
    const pending = parseReadingDetail(readingDto());
    if (!completed || !pending) throw new Error("fixture invalid");
    const done = renderToStaticMarkup(<InterpretationPanel reading={completed} initialMessages={base} />);
    expect(done.indexOf("Hỏi tiếp")).toBeGreaterThan(done.indexOf("Câu hỏi suy ngẫm hai?"));
    expect(done).toContain('data-testid="follow-up-input"');
    const waiting = renderToStaticMarkup(<InterpretationPanel reading={pending} />);
    expect(waiting).not.toContain('data-testid="follow-up-chat"');
  });

  it("shows a loading state when messages are not server-rendered", () => {
    const html = renderToStaticMarkup(<FollowUpChat readingId={READING_ID} initialMessages={null} />);
    expect(html).toContain('aria-busy="true"');
  });
});
