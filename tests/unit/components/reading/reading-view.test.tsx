// Implements: FR-UI-007, FR-UI-008, FR-READ-012, FR-READ-021, FR-UI-012, FR-SEC-007, FR-UI-017 — trang kết quả render tới string
// (react-dom/server): thứ tự section, ghép cards_analysis với lá, disclaimer cố định, lá hiện ngay khi AI chưa xong, nội dung
// AI là text; bố cục thu gọn (FR-UI-017): mở sẵn thông điệp chính, ý chính từng lá, lời khuyên — phần còn lại trong <details>.
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseInterpretation, parseReadingDetail, type ReadingDetail } from "@/components/reading/api-client";
import { readAloudSections } from "@/components/reading/read-aloud-sections";
import { matchCardAnalyses, ReadingView } from "@/components/reading/reading-view";
import { buildSpeechQueue } from "@/components/reading/speech-queue";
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

function testIds(html: string): string[] {
  return [...html.matchAll(/data-testid="([^"]+)"/g)].map((m) => m[1]).filter((id) => id.startsWith("result-"));
}

/** HTML của section có data-testid cho trước (section không lồng section). */
function section(html: string, testId: string): string {
  return html.match(new RegExp(`<section[^>]*data-testid="${testId}"[^>]*>[\\s\\S]*?</section>`))?.[0] ?? "";
}

/** Các khối <details> (không lồng nhau trên trang kết quả) và phần HTML còn lại khi bỏ hết chúng — tức phần mở sẵn. */
function detailsBlocks(html: string): string[] {
  return html.match(/<details\b[^>]*>[\s\S]*?<\/details>/g) ?? [];
}
function openPart(html: string): string {
  return html.replace(/<details\b[^>]*>[\s\S]*?<\/details>/g, "");
}

const completed = detail(completedReadingDto());
const pending = detail(readingDto());
const s = resultText.sections;

describe("interpretation render", () => {
  it("renders the sections in the FR-UI-017 order: main message → cards → each card → advice → more", () => {
    const html = renderToStaticMarkup(
      <ReadingView reading={completed} analysis={{ kind: "ready", interpretation: interpretation() }} />,
    );
    expect(headings(html, "h1")).toEqual([resultText.title]);
    expect(headings(html, "h2")).toEqual([
      s.question,
      s.mainMessage,
      s.cards,
      s.cardMeanings,
      s.advice,
      resultText.story,
      s.opportunities,
      s.challenges,
      s.reflection,
    ]);
    expect(testIds(html)).toEqual([
      "result-question",
      "result-overview",
      "result-cards",
      "result-card-meanings",
      "result-advice",
      "result-more",
      "result-story",
      "result-opportunities",
      "result-challenges",
      "result-reflection",
      "result-disclaimer",
    ]);
    const order = [
      completed.question,
      "Tóm tắt luận giải.",
      "Chàng Khờ",
      "Ý nghĩa bộ bài 0.",
      "Phân tích lá Chàng Khờ.",
      "Lời khuyên cụ thể.",
      "Luận giải tổng thể.",
      "Cơ hội một",
      "Thách thức một",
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
    expect(headings(html, "h2")).toHaveLength(9);
    expect(resultText).not.toHaveProperty("aiDisclaimerLabel");
  });

  it("titles the overall interpretation as the story of the spread, its own section after the main message (FR-READ-021)", () => {
    const html = renderToStaticMarkup(<ReadingView reading={completed} analysis={{ kind: "ready", interpretation: interpretation() }} />);
    const overview = section(html, "result-overview");
    expect(overview).toContain("Tóm tắt luận giải.");
    expect(overview).not.toContain("Luận giải tổng thể.");
    expect(headings(overview, "h3")).toEqual([]);
    const story = section(html, "result-story");
    expect(headings(story, "h2")).toEqual([resultText.story]);
    expect(story).toContain("Luận giải tổng thể.");
    expect(html.indexOf("Tóm tắt luận giải.")).toBeLessThan(html.indexOf("Luận giải tổng thể."));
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

// Implements: FR-UI-017 — trang kết quả thu gọn (T-049): mở sẵn thông điệp chính, câu đầu (ý chính) của phân tích từng lá
// và lời khuyên; phần còn lại của từng lá ("Đọc thêm") và "Xem thêm" (câu chuyện, cơ hội, thách thức, suy ngẫm) nằm trong
// <details> gốc đang đóng — dùng được bằng bàn phím, không cần JS. Áp cho mọi reading đã lưu (v2/v3/v4).
describe("progressive disclosure (FR-UI-017)", () => {
  const FOOL_LEAD = "Lá Chàng Khờ mời bạn bước ra khỏi vùng an toàn quen thuộc.";
  const FOOL_REST = "Áp vào công việc, hãy thử một dự án nhỏ. Dấu hiệu nên để ý: một lời mời bất ngờ.";
  const DEATH_LEAD = "Lá Cái Chết ngược cho thấy bạn đang níu giữ một điều đã cũ.";
  const DEATH_REST = "Bạn nhắc tới nhóm mới — hãy để nhóm cũ lại phía sau.\nDấu hiệu: bạn hay so sánh hai nơi.";
  const SUN_ONLY = "Phân tích lá Mặt Trời.";

  const longInterpretation = (overrides: Record<string, unknown> = {}) =>
    interpretation({
      cards_analysis: [
        { card_name: "The Fool", position: "past", orientation: "upright", interpretation: `${FOOL_LEAD} ${FOOL_REST}` },
        { card_name: "Death", position: "present", orientation: "reversed", interpretation: `${DEATH_LEAD} ${DEATH_REST}` },
        { card_name: "The Sun", position: "future", orientation: "upright", interpretation: SUN_ONLY },
      ],
      ...overrides,
    });
  const render = (reading: ReadingDetail = completed, i = longInterpretation()) =>
    renderToStaticMarkup(<ReadingView reading={reading} analysis={{ kind: "ready", interpretation: i }} />);

  it("keeps the main message, each card's main point and the advice open — outside every collapsed region", () => {
    const open = openPart(render());
    for (const text of ["Tóm tắt luận giải.", FOOL_LEAD, DEATH_LEAD, SUN_ONLY, "Lời khuyên cụ thể."]) expect(open).toContain(text);
    expect(open).toContain(`data-testid="result-overview"`);
    expect(open).toContain(`data-testid="result-advice"`);
    // Nhãn luận giải AI của từng lá vẫn hiện (e2e đếm nhãn này).
    expect(open.split(resultText.card.aiMeaning)).toHaveLength(4);
  });

  it("puts the rest of each card analysis behind a closed 'Đọc thêm' toggle named after the card", () => {
    const html = render();
    const more = detailsBlocks(html).filter((block) => block.includes('data-testid="card-analysis-more"'));
    expect(more).toHaveLength(2);
    for (const block of more) {
      expect(block).not.toMatch(/<details[^>]*\sopen/);
      expect(block).toMatch(/<summary\b[^>]*>[\s\S]*Đọc thêm[\s\S]*<\/summary>/);
    }
    expect(more[0]).toContain(FOOL_REST);
    expect(more[0]).toContain(resultText.card.readMoreLabel("Chàng Khờ", "Quá khứ"));
    expect(more[1]).toContain(DEATH_REST);
    expect(more[1]).toContain(resultText.card.readMoreLabel("Cái Chết", "Hiện tại"));
    // Phần còn lại không lọt ra ngoài vùng thu gọn; lá chỉ có một câu thì không có "Đọc thêm".
    const open = openPart(html);
    expect(open).not.toContain("Áp vào công việc");
    expect(open).not.toContain("Bạn nhắc tới nhóm mới");
    expect(html).not.toContain(resultText.card.readMoreLabel("Mặt Trời", "Tương lai"));
  });

  it("shows the main point before its 'Đọc thêm' toggle inside each card", () => {
    const html = render();
    const meanings = section(html, "result-card-meanings");
    const fool = meanings.slice(meanings.indexOf("Chàng Khờ"), meanings.indexOf("Cái Chết"));
    expect(fool.indexOf(resultText.card.aiMeaning)).toBeLessThan(fool.indexOf(FOOL_LEAD));
    expect(fool.indexOf(FOOL_LEAD)).toBeLessThan(fool.indexOf('data-testid="card-analysis-more"'));
  });

  it("gathers the story, opportunities, challenges and reflection questions in one closed 'Xem thêm' region after the advice", () => {
    const html = render();
    const more = detailsBlocks(html).filter((block) => block.includes('data-testid="result-more"'));
    expect(more).toHaveLength(1);
    const [region] = more;
    expect(region).not.toMatch(/<details[^>]*\sopen/);
    const summary = region.match(/<summary\b[^>]*>([\s\S]*?)<\/summary>/)?.[1] ?? "";
    expect(summary).toContain(resultText.more.toggle);
    expect(summary).toContain(resultText.more.hint);
    expect(testIds(region)).toEqual(["result-more", "result-story", "result-opportunities", "result-challenges", "result-reflection"]);
    for (const text of ["Luận giải tổng thể.", "Cơ hội hai", "Thách thức một", "Câu hỏi suy ngẫm hai?"]) {
      expect(region).toContain(text);
      expect(openPart(html)).not.toContain(text);
    }
    expect(region).not.toContain("Lời khuyên cụ thể.");
    expect(html.indexOf('data-testid="result-advice"')).toBeLessThan(html.indexOf('data-testid="result-more"'));
  });

  it("keeps feedback, the fixed disclaimer and the follow-up slot open, after the collapsed region", () => {
    const html = renderToStaticMarkup(
      <ReadingView
        reading={completed}
        analysis={{ kind: "ready", interpretation: longInterpretation() }}
        followUp={<section id="follow-up-slot">chat</section>}
      />,
    );
    const open = openPart(html);
    for (const text of [feedbackText.question, vi.disclaimer, "follow-up-slot"]) {
      expect(open).toContain(text);
      expect(html.indexOf(text)).toBeGreaterThan(html.indexOf('data-testid="result-more"'));
    }
    expect(html.indexOf(feedbackText.question)).toBeLessThan(html.indexOf(vi.disclaimer));
  });

  it("puts the read-aloud control after the main message and the interpretation status under the cards", () => {
    const html = renderToStaticMarkup(
      <ReadingView
        reading={completed}
        analysis={{ kind: "ready", interpretation: longInterpretation() }}
        status={<p>status-slot</p>}
        readAloud={<div>read-aloud-slot</div>}
      />,
    );
    const at = (text: string) => html.indexOf(text);
    expect(at("Tóm tắt luận giải.")).toBeLessThan(at("read-aloud-slot"));
    expect(at("read-aloud-slot")).toBeLessThan(at('data-testid="result-cards"'));
    expect(at('data-testid="result-cards"')).toBeLessThan(at("status-slot"));
    expect(at("status-slot")).toBeLessThan(at('data-testid="result-card-meanings"'));
  });

  it("shows skeletons for the open parts while interpreting, and no collapsed region yet", () => {
    const html = renderToStaticMarkup(<ReadingView reading={pending} analysis={{ kind: "loading" }} />);
    expect(section(html, "result-overview")).toContain("animate-pulse");
    expect(section(html, "result-advice")).toContain("animate-pulse");
    expect(html.indexOf('data-testid="result-overview"')).toBeLessThan(html.indexOf('data-testid="result-cards"'));
    expect(html).not.toContain('data-testid="result-more"');
    expect(html).not.toContain('data-testid="card-analysis-more"');
    expect(html).not.toContain(resultText.more.toggle);
  });

  it("shows no collapsed region when there is no interpretation", () => {
    const html = renderToStaticMarkup(<ReadingView reading={pending} analysis={{ kind: "none" }} />);
    expect(html).not.toContain('data-testid="result-more"');
    expect(html).not.toContain('data-testid="card-analysis-more"');
  });

  it("applies the same layout to a stored v2 interpretation (AI disclaimer field ignored)", () => {
    const v2 = detail(
      completedReadingDto({
        interpretation: { ...interpretationFixture({ cards_analysis: longInterpretation().cards_analysis }), disclaimer: "Lưu ý riêng do AI viết." },
      }),
    );
    const html = render(v2, v2.interpretation!);
    expect(openPart(html)).toContain(FOOL_LEAD);
    expect(openPart(html)).not.toContain("Áp vào công việc");
    expect(detailsBlocks(html).filter((b) => b.includes('data-testid="card-analysis-more"'))).toHaveLength(2);
    expect(html).not.toContain("Lưu ý riêng do AI viết.");
  });

  it("renders the main point and the rest of a card analysis as text (FR-SEC-007)", () => {
    const html = renderToString(
      <ReadingView
        reading={completed}
        analysis={{
          kind: "ready",
          interpretation: longInterpretation({
            cards_analysis: [
              {
                card_name: "The Fool",
                position: "past",
                orientation: "upright",
                interpretation: "Lá này mở ra <img src=x onerror=alert(1)> một hướng mới cho bạn. Phần sau <script>alert(1)</script> vẫn là chữ.",
              },
            ],
          }),
        }}
      />,
    );
    expect(html).not.toMatch(/<img[^>]*onerror/i);
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("Lá này mở ra &lt;img src=x onerror=alert(1)&gt; một hướng mới cho bạn.");
    expect(html).toContain("Phần sau &lt;script&gt;alert(1)&lt;/script&gt; vẫn là chữ.");
  });

  // FR-UI-016: "Nghe luận giải" đọc từ dữ liệu luận giải, không từ DOM — phần thu gọn vẫn được đọc đủ.
  it("still reads aloud everything, including the collapsed parts, with the main message titled as on the page", () => {
    const i = longInterpretation();
    const sections = readAloudSections(completed.cards, i);
    expect(sections[0]).toEqual({ title: s.mainMessage, text: "Tóm tắt luận giải." });
    const cardTexts = sections.slice(1, 4).map((section) => section.text);
    expect(cardTexts).toEqual([`${FOOL_LEAD} ${FOOL_REST}`, `${DEATH_LEAD} ${DEATH_REST}`, SUN_ONLY]);
    const spoken = buildSpeechQueue(sections).join(" ");
    for (const text of [
      FOOL_REST,
      "Dấu hiệu: bạn hay so sánh hai nơi.",
      resultText.story,
      "Luận giải tổng thể.",
      "Cơ hội một",
      "Thách thức một",
      "Lời khuyên cụ thể.",
      "Câu hỏi suy ngẫm hai?",
    ]) {
      expect(spoken).toContain(text);
    }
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
