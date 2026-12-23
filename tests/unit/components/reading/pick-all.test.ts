// Implements: FR-UI-015, FR-DRAW-011 — "Rút ngẫu nhiên tất cả": tự chọn các lá úp còn thiếu theo thứ tự trình diễn tất
// định (không trùng, không vượt N, giữ lá đã chọn, không làm gì khi đã khoá) và chỉ cho đúng MỘT request. R1: chỉ số lá
// úp chỉ là trình diễn — lá thật vẫn do server rút và map theo display_order.
import { describe, expect, it } from "vitest";
import {
  applyPick,
  applyPickAll,
  canPickAll,
  initSelection,
  pickAllRemaining,
  selectionReducer,
  type SelectionState,
} from "@/components/reading/selection";
import { FACE_DOWN_DECK_SIZE } from "@/components/tarot/deck-layout";
import { SPREAD_CONFIG, SPREAD_TYPES } from "@/modules/reading/spread-config";

function pickMany(state: SelectionState, indexes: number[]): SelectionState {
  return indexes.reduce((s, index) => selectionReducer(s, { type: "pick", index }), state);
}

function expectValidComplete(state: SelectionState) {
  expect(state.picks).toHaveLength(state.required);
  expect(new Set(state.picks).size).toBe(state.picks.length);
  for (const index of state.picks) {
    expect(Number.isInteger(index)).toBe(true);
    expect(index).toBeGreaterThanOrEqual(0);
    expect(index).toBeLessThan(state.deckSize);
  }
  expect(state.locked).toBe(true);
}

describe("pickAllRemaining", () => {
  it.each(SPREAD_TYPES)("fills a fresh %s selection to exactly N distinct face-down cards and locks it", (type) => {
    const state = pickAllRemaining(initSelection(SPREAD_CONFIG[type].cardCount, FACE_DOWN_DECK_SIZE));
    expectValidComplete(state);
    expect(state.required).toBe(SPREAD_CONFIG[type].cardCount);
  });

  it("keeps the cards already chosen, in click order, and only adds the missing ones (10-card spread, 2 chosen)", () => {
    const start = pickMany(initSelection(10, FACE_DOWN_DECK_SIZE), [13, 4]);
    const state = pickAllRemaining(start);
    expectValidComplete(state);
    expect(state.picks.slice(0, 2)).toEqual([13, 4]);
    expect(state.picks.slice(2)).not.toContain(13);
    expect(state.picks.slice(2)).not.toContain(4);
  });

  it("is deterministic: the same state always gives the same presentation order", () => {
    const start = pickMany(initSelection(10, FACE_DOWN_DECK_SIZE), [7]);
    expect(pickAllRemaining(start).picks).toEqual(pickAllRemaining(start).picks);
  });

  it("spreads the added cards across the whole face-down deck rather than taking a block", () => {
    const { picks } = pickAllRemaining(initSelection(10, FACE_DOWN_DECK_SIZE));
    const sorted = [...picks].sort((a, b) => a - b);
    // Hai lá liền nhau trong thứ tự trình diễn cách nhau ít nhất 2 lá úp, và trải từ nửa trái sang nửa phải.
    for (let k = 1; k < sorted.length; k += 1) expect(sorted[k] - sorted[k - 1]).toBeGreaterThanOrEqual(2);
    expect(sorted[0]).toBeLessThan(FACE_DOWN_DECK_SIZE / 4);
    expect(sorted.at(-1)).toBeGreaterThan((FACE_DOWN_DECK_SIZE * 3) / 4);
  });

  it("can take the whole deck when N equals the deck size", () => {
    const state = pickAllRemaining(initSelection(12, 12));
    expectValidComplete(state);
    expect([...state.picks].sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, i) => i));
  });

  it("does nothing on a locked selection (same object back, so React bails out)", () => {
    const locked = pickMany(initSelection(3, FACE_DOWN_DECK_SIZE), [1, 2, 3]);
    expect(locked.locked).toBe(true);
    expect(pickAllRemaining(locked)).toBe(locked);
    expect(pickAllRemaining(locked, [9, 10])).toBe(locked);
  });

  it("does not mutate the given state", () => {
    const start = pickMany(initSelection(5, FACE_DOWN_DECK_SIZE), [0]);
    const snapshot = structuredClone(start);
    pickAllRemaining(start);
    expect(start).toEqual(snapshot);
  });

  it("follows an explicit presentation order, skipping invalid, duplicate and already chosen indexes", () => {
    const start = pickMany(initSelection(4, FACE_DOWN_DECK_SIZE), [5]);
    const state = pickAllRemaining(start, [5, -1, 30, 2.5, 8, 8, 1, 20, 3]);
    expect(state.picks).toEqual([5, 8, 1, 20]);
    expect(state.locked).toBe(true);
  });

  it("completes from the default order when the explicit order runs out, never going beyond N", () => {
    const state = pickAllRemaining(initSelection(6, FACE_DOWN_DECK_SIZE), [0, 21]);
    expectValidComplete(state);
    expect(state.picks.slice(0, 2)).toEqual([0, 21]);
  });
});

describe("applyPickAll (one request)", () => {
  it("10-card spread with 2 chosen: one press selects all 10 and asks for exactly one request", () => {
    let state = initSelection(10, FACE_DOWN_DECK_SIZE);
    let requests = 0;
    for (const index of [3, 17]) {
      const step = applyPick(state, index);
      state = step.state;
      if (step.shouldSend) requests += 1;
    }
    for (let press = 0; press < 3; press += 1) {
      const step = applyPickAll(state);
      state = step.state;
      if (step.shouldSend) requests += 1;
    }
    expectValidComplete(state);
    expect(requests).toBe(1);
  });

  it("does not ask for a request when nothing changes", () => {
    const locked = pickAllRemaining(initSelection(1, FACE_DOWN_DECK_SIZE));
    expect(applyPickAll(locked)).toEqual({ state: locked, shouldSend: false });
  });

  it("does not send again after cards were picked one by one up to N", () => {
    let state = initSelection(2, FACE_DOWN_DECK_SIZE);
    state = applyPick(state, 0).state;
    const last = applyPick(state, 1);
    expect(last.shouldSend).toBe(true);
    expect(applyPickAll(last.state).shouldSend).toBe(false);
  });
});

describe("canPickAll", () => {
  it("is true while cards are missing and the selection is open", () => {
    expect(canPickAll(initSelection(10, FACE_DOWN_DECK_SIZE))).toBe(true);
    expect(canPickAll(pickMany(initSelection(10, FACE_DOWN_DECK_SIZE), [1, 2]))).toBe(true);
  });

  it("is false once the selection is complete or locked", () => {
    expect(canPickAll(pickMany(initSelection(2, FACE_DOWN_DECK_SIZE), [1, 2]))).toBe(false);
    expect(canPickAll({ required: 3, picks: [1], locked: true })).toBe(false);
    expect(canPickAll({ required: 2, picks: [1, 2], locked: false })).toBe(false);
  });
});
