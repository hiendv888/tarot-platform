// Implements: FR-UI-007, FR-UI-008, FR-READ-012, FR-READ-021, FR-UI-012, FR-SEC-007 — trang kết quả render tới string (react-dom/server):
// thứ tự section, ghép cards_analysis với lá, disclaimer cố định, lá hiện ngay khi AI chưa xong, nội dung AI là text.
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseInterpretation, parseReadingDetail, type ReadingDetail } from "@/components/reading/api-client";
import { matchCardAnalyses, ReadingView } from "@/components/reading/reading-view";
import { resultText } from "@/lib/i18n/result";
import { feedbackText } from "@/lib/i18n/feedback";
import { vi } from "@/lib/i18n/vi";
import { completedReadingDto, interpretationFixture, readingDto } from "@/tests/helpers/ui-fixtures";

function detail(dto: unknown): ReadingDetail {
  const parsed = parseReadingDetail(dto);
  if (!parsed) throw new Error("fixture invalid");
  return parsed;
}

function interpretation(overrides: Record<string, unknown> = {}) {
  const parsed = parseInterpretation(interpretationFixture(overrides));
  if (!parsed) throw new Error("fixture invalid");
  return parsed;
}

function headings(html: string, level: "h1" | "h2" | "h3"): string[] {
  return [...html.matchAll(new RegExp(`<${level}\\b[^>]*>([^<]*)</${level}>`, "g"))].map((m) => m[1]);
}

const completed = detail(completedReadingDto());
const pending = detail(readingDto());
const s = resultText.sections;

describe("interpretation render", () => {
  it("renders the sections in the PLAN §10.5 order", () => {
    const html = renderToStaticMarkup(
      <ReadingView reading={completed} analysis={{ kind: "ready", interpretation: interpretation() }} />,
    );
    expect(headings(html, "h1")).toEqual([resultText.title]);
    expect(headings(html, "h2")).toEqual([
      s.question,
      s.cards,
      s.cardMeanings,
      s.overview,
      s.opportunities,
      s.challenges,
      s.advice,
      s.reflection,
    ]);
    const order = [
      completed.question,
      "Chàng Khờ",
      "Ý nghĩa bộ bài 0.",
      "Phân tích lá Chàng Khờ.",
      "Tóm tắt luận giải.",
      "Luận giải tổng thể.",
      "Cơ hội một",
      "Thách thức một",
      "Lời khuyên cụ thể.",
      "Câu hỏi suy ngẫm một?",
      vi.disclaimer,
    ].map((text) => html.indexOf(text));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("renders the follow-up slot after every interpretation section", () => {
    const html = renderToStaticMarkup(
      <ReadingView
        reading={completed}
        analysis={{ kind: "ready", interpretation: interpretation() }}
        followUp={<section id="follow-up-slot">chat</section>}
      />,
    );
    expect(html.indexOf("follow-up-slot")).toBeGreaterThan(html.indexOf("Câu hỏi suy ngẫm hai?"));
    expect(html.indexOf("follow-up-slot")).toBeGreaterThan(html.indexOf(vi.disclaimer));
  });

  it("matches each cards_analysis entry to its drawn card by position, whatever the order", () => {
    const matched = matchCardAnalyses(completed.cards, interpretation().cards_analysis);
    expect(matched.map((m) => m?.interpretation)).toEqual([
      "Phân tích lá Chàng Khờ.",
      "Phân tích lá Cái Chết.",
      "Phân tích lá Mặt Trời.",
    ]);
  });

  it("falls back to the card name when the position does not match", () => {
    const analyses = [
      { card_name: "the sun", position: "?", orientation: "upright" as const, interpretation: "Sun" },
      { card_name: "Chàng Khờ", position: "?", orientation: "upright" as const, interpretation: "Fool" },
    ];
    const matched = matchCardAnalyses(completed.cards, analyses);
    expect(matched.map((m) => m?.interpretation ?? null)).toEqual(["Fool", null, "Sun"]);
  });

  it("renders AI content containing HTML as text — no element is created (FR-SEC-007)", () => {
    const xss = '<img src=x onerror=alert(1)>';
    const html = renderToString(
      <ReadingView
        reading={detail(completedReadingDto({ question: xss }))}
        analysis={{
          kind: "ready",
          interpretation: interpretation({
            summary: xss,
            overall_interpretation: xss,
            advice: xss,
            positive_aspects: [xss],
            challenges: [xss],
            reflection_questions: [xss],
            disclaimer: xss,
            cards_analysis: [
              { card_name: "The Fool", position: "past", orientation: "upright", interpretation: xss },
              { card_name: "Death", position: "present", orientation: "reversed", interpretation: xss },
              { card_name: "The Sun", position: "future", orientation: "upright", interpretation: xss },
            ],
          }),
        }}
      />,
    );
    expect(html).not.toContain("<img src=x");
    expect(html).not.toMatch(/<img[^>]*onerror/i);
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  it("always shows the fixed disclaimer for a v3 interpretation, which has none of its own (FR-READ-012, FR-READ-021)", () => {
    const html = renderToStaticMarkup(<ReadingView reading={completed} analysis={{ kind: "ready", interpretation: interpretation() }} />);
    const aside = html.match(/<aside[^>]*result-disclaimer[^>]*>[\s\S]*?<\/aside>/)?.[0] ?? "";
    expect(aside).toContain(vi.disclaimer);
    expect(aside.match(/<p\b/g)).toHaveLength(1);
  });

  it("never shows the AI-written disclaimer of a stored v2 reading, only the fixed one (FR-READ-021)", () => {
    const v2 = detail(completedReadingDto({ interpretation: interpretationFixture({ disclaimer: "Lưu ý riêng do AI viết." }) }));
    expect(v2.interpretation).not.toBeNull();
    const html = renderToStaticMarkup(<ReadingView reading={v2} analysis={{ kind: "ready", interpretation: v2.interpretation! }} />);
    expect(html).toContain(vi.disclaimer);
    expect(html).not.toContain("Lưu ý riêng do AI viết.");
    expect(headings(html, "h2")).toHaveLength(8);
    expect(resultText).not.toHaveProperty("aiDisclaimerLabel");
  });

  it("titles the overall interpretation as the story of the spread, after the direct answer (FR-READ-021)", () => {
    const html = renderToStaticMarkup(<ReadingView reading={completed} analysis={{ kind: "ready", interpretation: interpretation() }} />);
    const overview = html.slice(html.indexOf('data-testid="result-overview"'), html.indexOf('data-testid="result-opportunities"'));
    expect(headings(overview, "h3")).toEqual([resultText.story]);
    expect(overview.indexOf("Tóm tắt luận giải.")).toBeLessThan(overview.indexOf(resultText.story));
    expect(overview.indexOf(resultText.story)).toBeLessThan(overview.indexOf("Luận giải tổng thể."));
  });

  // FR-UI-012 / FR-READ-020: bối cảnh người dùng đã nhập hiển thị lại ở phần câu hỏi (trang kết quả và lịch sử).
  it("shows the user's context under the question, as text", () => {
    const context = "Tôi vừa chuyển nhóm <b>hai tháng</b>, sếp mới khá khó tính.";
    const html = renderToString(<ReadingView reading={detail(completedReadingDto({ context }))} analysis={{ kind: "loading" }} />);
    const question = html.slice(html.indexOf('data-testid="result-question"'), html.indexOf('data-testid="result-cards"'));
    expect(question).toContain(resultText.contextLabel);
    expect(question).toContain("Tôi vừa chuyển nhóm &lt;b&gt;hai tháng&lt;/b&gt;, sếp mới khá khó tính.");
    expect(question).not.toContain("<b>");
    expect(question.indexOf(completed.question)).toBeLessThan(question.indexOf(resultText.contextLabel));
  });

  it("shows no context block when the reading has no context", () => {
    const html = renderToStaticMarkup(<ReadingView reading={completed} analysis={{ kind: "ready", interpretation: interpretation() }} />);
    expect(html).not.toContain(resultText.contextLabel);
  });

  it("shows the cards and deck meanings immediately while interpreting, with skeletons for AI parts (FR-UI-008)", () => {
    const html = renderToStaticMarkup(<ReadingView reading={pending} analysis={{ kind: "loading" }} />);
    for (const name of ["Chàng Khờ", "Cái Chết", "Mặt Trời", "The Fool", "Death", "The Sun"]) expect(html).toContain(name);
    expect(html).toContain("Ý nghĩa bộ bài 1.");
    expect(html).toContain("/tarot/cards/death.webp");
    expect(html).toContain(vi.disclaimer);
    expect(html).toContain("animate-pulse");
    expect(html).not.toContain("Tóm tắt luận giải.");
  });

  it("shows when the reading was made, in Vietnam time", () => {
    const html = renderToStaticMarkup(<ReadingView reading={pending} analysis={{ kind: "loading" }} />);
    expect(html).toContain('dateTime="2026-12-23T08:00:00.000Z"');
    expect(html).toContain("23/12/2026 15:00");
  });

  it("marks a reversed card as 'Ngược' and rotates its image", () => {
    const html = renderToStaticMarkup(<ReadingView reading={pending} analysis={{ kind: "loading" }} />);
    expect(html).toContain("Ngược");
    expect(html).toMatch(/<img[^>]*class="[^"]*rotate-180[^"]*"[^>]*death\.webp|death\.webp[^>]*class="[^"]*rotate-180/);
  });

  it("shows keywords up front and keeps the deck meaning collapsed behind a toggle (INPUT 2026-12-23)", () => {
    const html = renderToStaticMarkup(<ReadingView reading={pending} analysis={{ kind: "loading" }} />);
    const details = html.match(/<details[^>]*>[\s\S]*?<\/details>/g) ?? [];
    expect(details).toHaveLength(3);
    for (const block of details) {
      expect(block).not.toMatch(/<details[^>]*\sopen/);
      expect(block).toContain(`<summary`);
      expect(block).toContain(resultText.card.deckMeaningToggle);
    }
    expect(details[1]).toContain("Ý nghĩa bộ bài 1.");
    const firstCard = html.slice(html.indexOf("result-card-meanings"));
    expect(firstCard.indexOf(resultText.card.keywords)).toBeLessThan(firstCard.indexOf("<details"));
  });

  it("prefers the Vietnamese deck meaning and falls back to the English one", () => {
    const html = renderToStaticMarkup(
      <ReadingView
        reading={detail(readingDto({ cards: [
          { ...completedReadingDto().cards[0], meaning_vi: null, keywords_vi: null },
          completedReadingDto().cards[1],
          completedReadingDto().cards[2],
        ] }))}
        analysis={{ kind: "loading" }}
      />,
    );
    expect(html).toContain("Deck meaning EN 0.");
    expect(html).not.toContain("Deck meaning EN 1.");
    expect(html).toContain("Ý nghĩa bộ bài 1.");
  });

  it("hides the AI sections (not the cards) when there is no interpretation to show", () => {
    const html = renderToStaticMarkup(<ReadingView reading={pending} analysis={{ kind: "none" }} status={<p>status-slot</p>} />);
    expect(headings(html, "h2")).toEqual([s.question, s.cards, s.cardMeanings]);
    expect(html).toContain("status-slot");
    expect(html).toContain("Chàng Khờ");
    expect(html).toContain(vi.disclaimer);
  });
});

// Implements: FR-UI-013, FR-ANA-003 — khối đánh giá 👍/👎 gắn vào trang kết quả (T-041, nối sau T-039).
describe("feedback prompt wiring", () => {
  it("shows the feedback prompt with the stored rating once the interpretation is ready", () => {
    const reading = detail(completedReadingDto({ feedback: "up" }));
    expect(reading.feedback).toBe("up");
    const html = renderToStaticMarkup(<ReadingView reading={reading} analysis={{ kind: "ready", interpretation: interpretation() }} />);
    expect(html).toContain(feedbackText.question);
    expect(html).toMatch(/aria-pressed="true"/);
  });

  it("hides the feedback prompt while interpreting or when there is no interpretation", () => {
    for (const analysis of [{ kind: "loading" as const }, { kind: "none" as const }]) {
      const html = renderToStaticMarkup(<ReadingView reading={completed} analysis={analysis} />);
      expect(html).not.toContain(feedbackText.question);
    }
  });

  it("reads feedback as null when the server sends nothing or an unknown value", () => {
    expect(detail(completedReadingDto()).feedback).toBeNull();
    expect(detail(completedReadingDto({ feedback: "maybe" })).feedback).toBeNull();
  });
});
