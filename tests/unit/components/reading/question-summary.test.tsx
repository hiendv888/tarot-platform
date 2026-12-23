// Implements: FR-UI-012 — bước chọn trải bài nhắc lại câu hỏi, chủ đề và bối cảnh (nếu có) của nháp; bối cảnh chỉ là
// text đã escape (R5, R11). Render bằng react-dom/server.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuestionSummary } from "@/app/reading/spread/spread-flow";
import { readingSpreadText } from "@/lib/i18n/reading";

describe("QuestionSummary on /reading/spread", () => {
  it("shows the context under its own label when the draft has one", () => {
    const html = renderToStaticMarkup(
      <QuestionSummary draft={{ question: "Mình cần chú ý điều gì?", topic: "career", context: "Vừa lên trưởng nhóm." }} />,
    );
    expect(readingSpreadText.summary.context).toBe("Bối cảnh");
    expect(html).toMatch(/<dt[^>]*>Bối cảnh<\/dt>\s*<dd[^>]*>Vừa lên trưởng nhóm\.<\/dd>/);
    expect(html).toContain("Mình cần chú ý điều gì?");
    expect(html).toContain("Công việc");
  });

  it("renders the context as escaped text", () => {
    const html = renderToStaticMarkup(
      <QuestionSummary draft={{ question: "Mình cần chú ý điều gì?", topic: "career", context: "<img src=x onerror=1>" }} />,
    );
    expect(html).toContain("&lt;img src=x onerror=1&gt;");
    expect(html).not.toContain("<img");
  });

  it("has no context row when the draft has no context", () => {
    const html = renderToStaticMarkup(
      <QuestionSummary draft={{ question: "Mình cần chú ý điều gì?", topic: "career", context: "" }} />,
    );
    expect(html).not.toContain(">Bối cảnh<");
  });
});
