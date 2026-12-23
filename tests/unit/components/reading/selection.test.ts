// Implements: FR-UI-005 — chọn lá trên bộ úp (không trùng, không quá N, khoá sau N, đúng một request) và
// map lá do server rút theo thứ tự người dùng bấm (R1: UI chỉ trình diễn, không quyết định lá).
import { describe, expect, it } from "vitest";
import type { ReadingCard } from "@/components/reading/api-client";
import {
  applyPick,
  createRequestGate,
  initSelection,
  mapPicksToCards,
  selectionReducer,
} from "@/components/reading/selection";

function card(display_order: number, slug: string, orientation: "upright" | "reversed" = "upright"): ReadingCard {
  return {
    card_id: `id_${slug}`,
    slug,
    name_en: slug,
    name_vi: slug,
    position: ["past", "present", "future"][display_order] ?? "message",
    position_label: "",
    orientation,
    image: `/tarot/cards/${slug}.webp`,
    thumb: `/tarot/cards/thumbs/${slug}.webp`,
    display_order,
    keywords: [],
    meaning: null,
    keywords_vi: null,
    meaning_vi: null,
  };
}

describe("selection reducer", () => {
  it("starts empty and unlocked", () => {
    const s = initSelection(3, 22);
    expect(s).toEqual({ required: 3, deckSize: 22, picks: [], locked: false });
  });

  it("rejects an impossible configuration", () => {
    expect(() => initSelection(0, 22)).toThrow();
    expect(() => initSelection(3, 2)).toThrow();
  });

  it("adds picks in click order", () => {
    let s = initSelection(3, 22);
    s = selectionReducer(s, { type: "pick", index: 7 });
    s = selectionReducer(s, { type: "pick", index: 2 });
    expect(s.picks).toEqual([7, 2]);
    expect(s.locked).toBe(false);
  });

  it("ignores a card that is already chosen (same state object, so React bails out)", () => {
    const s = selectionReducer(initSelection(3, 22), { type: "pick", index: 4 });
    expect(selectionReducer(s, { type: "pick", index: 4 })).toBe(s);
  });

  it("ignores indexes outside the face-down deck", () => {
    const s = initSelection(3, 22);
    for (const index of [-1, 22, 1.5, Number.NaN]) {
      expect(selectionReducer(s, { type: "pick", index })).toBe(s);
    }
  });

  it("locks once N cards are chosen and ignores further picks", () => {
    let s = initSelection(1, 22);
    s = selectionReducer(s, { type: "pick", index: 10 });
    expect(s.locked).toBe(true);
    expect(selectionReducer(s, { type: "pick", index: 11 })).toBe(s);
  });
});

describe("selection mapping", () => {
  it("rapidly clicking 5 cards on a 3-card spread selects 3 and asks for exactly one request", () => {
    let state = initSelection(3, 22);
    let requests = 0;
    for (const index of [3, 9, 9, 14, 20]) {
      const step = applyPick(state, index);
      state = step.state;
      if (step.shouldSend) requests += 1;
    }
    expect(state.picks).toEqual([3, 9, 14]);
    expect(state.locked).toBe(true);
    expect(requests).toBe(1);
  });

  it("maps the k-th clicked card to the server card with display_order k, whatever order the array has", () => {
    const server = [card(2, "the-sun", "reversed"), card(0, "the-fool"), card(1, "death")];
    const slots = mapPicksToCards([17, 4, 11], server);
    expect(slots).toEqual([
      { deckIndex: 17, card: server[1] },
      { deckIndex: 4, card: server[2] },
      { deckIndex: 11, card: server[0] },
    ]);
  });

  it("keeps the server's card and orientation untouched (the UI never decides cards)", () => {
    const server = [card(0, "the-tower", "reversed")];
    const slots = mapPicksToCards([5], server);
    expect(slots?.[0].card).toBe(server[0]);
    expect(slots?.[0].card.orientation).toBe("reversed");
  });

  it("refuses to map when the server returned a different number of cards", () => {
    expect(mapPicksToCards([1, 2, 3], [card(0, "a"), card(1, "b")])).toBeNull();
    expect(mapPicksToCards([1], [card(0, "a"), card(1, "b")])).toBeNull();
  });

  it("refuses to map when display_order is not exactly 0..N-1", () => {
    expect(mapPicksToCards([1, 2], [card(0, "a"), card(0, "b")])).toBeNull();
    expect(mapPicksToCards([1, 2], [card(1, "a"), card(2, "b")])).toBeNull();
  });

  it("does not mutate the server card array", () => {
    const server = [card(1, "b"), card(0, "a")];
    mapPicksToCards([8, 9], server);
    expect(server.map((c) => c.slug)).toEqual(["b", "a"]);
  });
});

describe("request gate", () => {
  it("lets one request start, blocks others until it finishes, then allows a retry", () => {
    const gate = createRequestGate();
    expect(gate.tryStart()).toBe(true);
    expect(gate.tryStart()).toBe(false);
    expect(gate.inFlight()).toBe(true);
    gate.finish();
    expect(gate.inFlight()).toBe(false);
    expect(gate.tryStart()).toBe(true);
  });
});
