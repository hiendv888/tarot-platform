// Implements: FR-UI-014, FR-UI-015, FR-UI-016, FR-DRAW-011 — nối trải bài chuyên sâu vào trang thật: "Rút ngẫu nhiên tất
// cả" và các lần bấm lá dồn về đúng MỘT request (body chỉ có question/topic/spread_type/context — R1); trang kết quả dùng
// SpreadLayout cho spread ≥ 4 lá và giữ nguyên bố cục cũ cho 1–3 lá; các phần đọc to lấy từ luận giải theo thứ tự đọc;
// chờ luận giải spread chuyên sâu báo có thể tới một phút; lịch sử hiện đủ 10 thumbnail gọn. Render bằng react-dom/server.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HistoryItemView } from "@/components/history/history-list";
import { thumbDensity } from "@/components/history/history-format";
import {
  parseInterpretation,
  parseReadingDetail,
  parseReadingListPage,
  type Interpretation,
  type ReadingDetail,
  type ReadingListItem,
} from "@/components/reading/api-client";
import { InterpretationPanelView } from "@/components/reading/interpretation-panel";
import { readAloudSections } from "@/components/reading/read-aloud-sections";
import { ReadingView } from "@/components/reading/reading-view";
import { createRequestGate, initSelection, type SelectionState } from "@/components/reading/selection";
import { cardsByPosition, interpretingMessage, isDeepSpread, usesSpreadLayout } from "@/components/reading/spread-display";
import { applyDeckEvent, readingRequestBody, type DeckEvent } from "@/components/reading/spread-flow-state";
import { FACE_DOWN_DECK_SIZE } from "@/components/tarot/deck-layout";
import { resultText } from "@/lib/i18n/result";
import { vi } from "@/lib/i18n/vi";
import { SPREAD_CONFIG, SPREAD_TYPES, spreadsByGroup, type SpreadType } from "@/modules/reading/spread-config";
import {
  completedReadingDto,
  spreadInterpretationFixture,
  spreadListItemDto,
  spreadReadingDto,
} from "@/tests/helpers/ui-fixtures";

const noop = () => {};

function detail(dto: unknown): ReadingDetail {
  const parsed = parseReadingDetail(dto);
  if (!parsed) throw new Error("fixture invalid");
  return parsed;
}

function interpretationOf(reading: ReadingDetail): Interpretation {
  if (!reading.interpretation) throw new Error("fixture has no interpretation");
  return reading.interpretation;
}

function listItem(dto: unknown): ReadingListItem {
  const page = parseReadingListPage({ readings: [dto], next_cursor: null });
  if (!page) throw new Error("fixture invalid");
  return page.readings[0];
}

function completedSpread(spread: SpreadType): ReadingDetail {
  return detail(spreadReadingDto(spread, { status: "completed", interpretation: spreadInterpretationFixture(spread) }));
}

/** Phần HTML của section có data-testid cho trước (section không lồng section). */
function section(html: string, testId: string): string {
  return html.match(new RegExp(`<section[^>]*data-testid="${testId}"[^>]*>[\\s\\S]*?</section>`))?.[0] ?? "";
}

describe("spread flow: deck events → exactly one create request (FR-UI-015, FR-DRAW-011)", () => {
  /** Chạy chuỗi sự kiện như spread-flow: cập nhật state, gửi khi `shouldSend` và cổng request cho phép. */
  function run(required: number, events: DeckEvent[]) {
    let state: SelectionState = initSelection(required, FACE_DOWN_DECK_SIZE);
    const gate = createRequestGate();
    const sent: (readonly number[])[] = [];
    for (const event of events) {
      const step = applyDeckEvent(state, event);
      state = step.state;
      if (step.shouldSend && gate.tryStart()) sent.push(state.picks);
    }
    return { state, sent };
  }

  it("'Rút ngẫu nhiên tất cả' on a fresh 10-card spread selects 10 distinct cards and sends once", () => {
    const { state, sent } = run(10, [{ type: "drawAll" }]);
    expect(state.locked).toBe(true);
    expect(new Set(state.picks).size).toBe(10);
    expect(sent).toHaveLength(1);
  });

  it("keeps two manual picks, fills the other 8 and still sends exactly once (FR-UI-015 Given)", () => {
    const { state, sent } = run(10, [
      { type: "pick", index: 4 },
      { type: "pick", index: 11 },
      { type: "drawAll" },
    ]);
    expect(state.picks.slice(0, 2)).toEqual([4, 11]);
    expect(state.picks).toHaveLength(10);
    expect(sent).toHaveLength(1);
  });

  it("ignores a second 'Rút ngẫu nhiên tất cả' and later card clicks — still one request", () => {
    const { state, sent } = run(10, [
      { type: "drawAll" },
      { type: "drawAll" },
      { type: "pick", index: 21 },
      { type: "drawAll" },
    ]);
    expect(state.picks).toHaveLength(10);
    expect(sent).toHaveLength(1);
  });

  it("manual picking a 5-card spread sends once, on the fifth card only", () => {
    const picks = [1, 4, 7, 10, 13].map((index): DeckEvent => ({ type: "pick", index }));
    const sends = picks.map((_, k) => run(5, picks.slice(0, k + 1)).sent.length);
    expect(sends).toEqual([0, 0, 0, 0, 1]);
    expect(run(5, [...picks, { type: "pick", index: 15 }, { type: "drawAll" }]).sent).toHaveLength(1);
  });

  it.each(SPREAD_TYPES)("%s: the create body carries only question/topic/spread_type/context — no card field (R1)", (spread) => {
    const body = readingRequestBody({ question: "Mình nên chú ý điều gì?", topic: "career", context: "Vừa đổi việc." }, spread);
    expect(body).toEqual({
      question: "Mình nên chú ý điều gì?",
      topic: "career",
      spread_type: spread,
      context: "Vừa đổi việc.",
    });
  });
});

describe("spread display choice", () => {
  it("uses the spread layout for every spread of 4 cards or more, the legacy row for 1–3", () => {
    for (const spread of SPREAD_TYPES) {
      const count = SPREAD_CONFIG[spread].cardCount;
      expect(usesSpreadLayout(spread, count)).toBe(count >= 4);
    }
    expect(usesSpreadLayout("one_card", 1)).toBe(false);
    expect(usesSpreadLayout("three_cards", 3)).toBe(false);
    expect(usesSpreadLayout("celtic_cross", 10)).toBe(true);
  });

  it("falls back to the legacy row when the card count does not match the spread", () => {
    expect(usesSpreadLayout("celtic_cross", 3)).toBe(false);
  });

  it("aligns cards to the SPREAD_CONFIG position order by position key, whatever the array order", () => {
    const cards = [...completedSpread("celtic_cross").cards].reverse();
    const aligned = cardsByPosition("celtic_cross", cards);
    expect(aligned.map((card) => card?.position)).toEqual(SPREAD_CONFIG.celtic_cross.positions.map((p) => p.key));
  });

  it("leaves an empty slot rather than guessing when a position has no card", () => {
    const cards = completedSpread("crossroads").cards.filter((card) => card.position !== "cost_a");
    const aligned = cardsByPosition("crossroads", cards);
    expect(aligned).toHaveLength(5);
    expect(aligned[2]).toBeNull();
    expect(aligned.filter(Boolean)).toHaveLength(4);
  });

  it("flags only the 'Chuyên sâu' group as deep", () => {
    for (const spread of spreadsByGroup("deep")) expect(isDeepSpread(spread)).toBe(true);
    for (const spread of spreadsByGroup("quick")) expect(isDeepSpread(spread)).toBe(false);
  });

  it("tells the user a deep reading can take up to a minute, and keeps the quick-spread copy unchanged", () => {
    expect(interpretingMessage("three_cards")).toBe(resultText.status.interpreting);
    expect(interpretingMessage("one_card")).toBe(resultText.status.interpreting);
    for (const spread of spreadsByGroup("deep")) {
      expect(interpretingMessage(spread)).toMatch(/một phút/);
      expect(interpretingMessage(spread)).not.toBe(resultText.status.interpreting);
    }
  });
});

describe("result page cards layout (FR-UI-015)", () => {
  it("lays a Celtic Cross out with SpreadLayout: 10 numbered, labelled slots in position order, one card each", () => {
    const reading = completedSpread("celtic_cross");
    const html = renderToStaticMarkup(
      <ReadingView reading={reading} analysis={{ kind: "ready", interpretation: interpretationOf(reading) }} />,
    );
    const cards = section(html, "result-cards");
    expect(cards).toContain('data-layout="celtic_cross"');
    const keys = [...cards.matchAll(/data-position="([^"]+)"/g)].map((m) => m[1]);
    expect(keys).toEqual(SPREAD_CONFIG.celtic_cross.positions.map((p) => p.key));
    expect(cards.match(/role="img"/g)).toHaveLength(10);
    for (const position of SPREAD_CONFIG.celtic_cross.positions) expect(cards).toContain(position.label);
    expect(cards).toContain("Hiện trạng");
    expect(cards).toContain("Kết quả tiềm năng");
    // Lá ở vị trí "Thách thức" (lá 2) là lá thứ hai của reading, nhãn truy cập gồm tên + chiều + vị trí.
    expect(cards).toMatch(/aria-label="Nhà Ảo Thuật \(The Magician\), Ngược, vị trí Thách thức"/);
  });

  it("lays out a 5-card deep spread on the labelled grid", () => {
    const html = renderToStaticMarkup(
      <ReadingView reading={detail(spreadReadingDto("crossroads"))} analysis={{ kind: "loading" }} />,
    );
    const cards = section(html, "result-cards");
    expect(cards).toContain('data-layout="grid"');
    expect(cards.match(/role="img"/g)).toHaveLength(5);
    expect(cards).toContain("Cái giá của hướng thứ hai");
  });

  it("lays out the 4-card 'Nhịp tuần' as a row through SpreadLayout", () => {
    const html = renderToStaticMarkup(<ReadingView reading={detail(spreadReadingDto("week_ahead"))} analysis={{ kind: "loading" }} />);
    expect(section(html, "result-cards")).toContain('data-layout="row"');
  });

  it("keeps the existing 3-column row for an old three-card reading (no SpreadLayout)", () => {
    const reading = detail(completedReadingDto());
    const html = renderToStaticMarkup(
      <ReadingView reading={reading} analysis={{ kind: "ready", interpretation: interpretationOf(reading) }} />,
    );
    const cards = section(html, "result-cards");
    expect(cards).not.toContain("data-layout");
    expect(cards).toMatch(/<ol class="[^"]*grid-cols-3/);
    expect(cards.match(/role="img"/g)).toHaveLength(3);
  });

  it("keeps the single-card layout for a one-card (daily) reading", () => {
    const html = renderToStaticMarkup(
      <ReadingView reading={detail(spreadReadingDto("one_card", { is_daily: true }))} analysis={{ kind: "loading" }} />,
    );
    const cards = section(html, "result-cards");
    expect(cards).not.toContain("data-layout");
    expect(cards).toMatch(/<ol class="[^"]*max-w-52 grid-cols-1/);
  });

  it("shows the spread name from SPREAD_CONFIG in the reading meta", () => {
    const html = renderToStaticMarkup(<ReadingView reading={detail(spreadReadingDto("celtic_cross"))} analysis={{ kind: "loading" }} />);
    expect(section(html, "result-question")).toContain(SPREAD_CONFIG.celtic_cross.label);
  });
});

describe("result page waiting copy for deep spreads", () => {
  function statusOf(spread: SpreadType): string {
    const html = renderToStaticMarkup(
      <InterpretationPanelView
        reading={detail(spreadReadingDto(spread))}
        view={{ kind: "loading" }}
        initialMessages={null}
        onRetry={noop}
        onFollowUpCrisis={noop}
      />,
    );
    return html.match(/<p[^>]*data-testid="interpretation-status"[^>]*>([^<]*)<\/p>/)?.[1] ?? "";
  }

  it("says a Celtic Cross interpretation can take up to a minute", () => {
    expect(statusOf("celtic_cross")).toBe(interpretingMessage("celtic_cross"));
    expect(statusOf("celtic_cross")).toMatch(/một phút/);
  });

  it("keeps the quick-spread copy for three cards", () => {
    expect(statusOf("three_cards")).toBe(resultText.status.interpreting);
  });
});

describe("read-aloud sections from an interpretation (FR-UI-016)", () => {
  const s = resultText.sections;

  it("reads summary → each card in reading order → story → opportunities → challenges → advice → reflection", () => {
    const reading = detail(completedReadingDto());
    expect(readAloudSections(reading.cards, interpretationOf(reading))).toEqual([
      { title: s.mainMessage, text: "Tóm tắt luận giải." },
      { title: "Quá khứ: Chàng Khờ (xuôi)", text: "Phân tích lá Chàng Khờ." },
      { title: "Hiện tại: Cái Chết (ngược)", text: "Phân tích lá Cái Chết." },
      { title: "Tương lai: Mặt Trời (xuôi)", text: "Phân tích lá Mặt Trời." },
      { title: resultText.story, text: "Luận giải tổng thể." },
      { title: s.opportunities, text: "Cơ hội một\nCơ hội hai" },
      { title: s.challenges, text: "Thách thức một" },
      { title: s.advice, text: "Lời khuyên cụ thể." },
      { title: s.reflection, text: "Câu hỏi suy ngẫm một?\nCâu hỏi suy ngẫm hai?" },
    ]);
  });

  it("titles each of the 10 Celtic Cross cards with its position label, Vietnamese name and orientation", () => {
    const reading = completedSpread("celtic_cross");
    const titles = readAloudSections(reading.cards, interpretationOf(reading))
      .slice(1, 11)
      .map((section) => section.title);
    expect(titles).toEqual(
      SPREAD_CONFIG.celtic_cross.positions.map((position, k) => {
        const card = reading.cards[k];
        return `${position.label}: ${card.name_vi} (${k % 2 === 1 ? "ngược" : "xuôi"})`;
      }),
    );
  });

  it("never reads an AI-written disclaimer, even on a stored v2 interpretation", () => {
    const v2 = parseInterpretation({ ...spreadInterpretationFixture("five_cards"), disclaimer: "Lưu ý riêng do AI viết." });
    if (!v2) throw new Error("fixture invalid");
    const cards = detail(spreadReadingDto("five_cards")).cards;
    const withExtra = { ...v2, disclaimer: "Lưu ý riêng do AI viết." } as Interpretation;
    const text = readAloudSections(cards, withExtra)
      .map((section) => `${section.title ?? ""} ${section.text}`)
      .join("\n");
    expect(text).not.toContain("Lưu ý riêng do AI viết.");
    expect(text).not.toContain(vi.disclaimer);
  });

  it("skips a card the interpretation does not cover instead of reading another card's text", () => {
    const reading = detail(completedReadingDto());
    const partial = { ...interpretationOf(reading), cards_analysis: interpretationOf(reading).cards_analysis.slice(0, 1) };
    const cardSections = readAloudSections(reading.cards, partial).filter((section) => /\((xuôi|ngược)\)$/.test(section.title ?? ""));
    expect(cardSections).toEqual([{ title: "Tương lai: Mặt Trời (xuôi)", text: "Phân tích lá Mặt Trời." }]);
  });
});

describe("history item with a 10-card spread", () => {
  const item = listItem(spreadListItemDto("celtic_cross", { status: "completed" }));
  const html = renderToStaticMarkup(<HistoryItemView item={item} onDelete={noop} />);

  it("renders all 10 card thumbnails", () => {
    expect(html.match(/<img\b/g)).toHaveLength(10);
    for (const card of item.cards) expect(html).toContain(card.thumb);
  });

  it("shows the spread name from SPREAD_CONFIG", () => {
    expect(html).toContain(SPREAD_CONFIG.celtic_cross.label);
    expect(vi.spreads.celtic_cross.name).toBe(SPREAD_CONFIG.celtic_cross.label);
  });

  it("switches to compact, wrapping thumbnails from 4 cards; keeps the regular size for 1–3", () => {
    expect(thumbDensity(1)).toBe("regular");
    expect(thumbDensity(3)).toBe("regular");
    expect(thumbDensity(4)).toBe("compact");
    expect(thumbDensity(10)).toBe("compact");
    const list = html.match(/<ul[^>]*aria-label="Các lá"[^>]*>/)?.[0] ?? "";
    expect(list).toContain('data-density="compact"');
    expect(list).toContain("flex-wrap");
  });

  it("still marks reversed cards in compact mode", () => {
    const reversed = item.cards.filter((card) => card.orientation === "reversed").length;
    expect(reversed).toBe(5);
    expect(html.match(/rotate-180/g)).toHaveLength(reversed);
    expect(html).toMatch(/alt="Nhà Ảo Thuật, Ngược"/);
  });
});
