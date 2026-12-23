// Implements: FR-DRAW-001, FR-DRAW-002, BR-DRAW-001, BR-DRAW-002, BR-DRAW-003, BR-DRAW-004
import { describe, expect, it } from "vitest";
import { drawCards } from "@/modules/reading/draw-engine";
import { cryptoRandomSource, type RandomSource } from "@/modules/reading/random";
import { SPREAD_CONFIG, SPREAD_CONFIG_VERSION, isSpreadType } from "@/modules/reading/spread-config";

const DECK = Array.from({ length: 78 }, (_, i) => `card_${String(i).padStart(2, "0")}`);

/** Nguồn tất định: luôn trả 0 → Fisher–Yates hoán vị xác định, orientation luôn upright. */
const zeroSource: RandomSource = { int: () => 0 };

function sequenceSource(values: number[]): RandomSource {
  let i = 0;
  return { int: (max) => values[i++ % values.length] % max };
}

describe("spread config", () => {
  it("defines one_card with a single 'message' position", () => {
    expect(SPREAD_CONFIG.one_card.cardCount).toBe(1);
    expect(SPREAD_CONFIG.one_card.positions.map((p) => p.key)).toEqual(["message"]);
    expect(SPREAD_CONFIG.one_card.positions[0].label).toBe("Thông điệp");
  });

  it("defines three_cards as past, present, future in order", () => {
    expect(SPREAD_CONFIG.three_cards.cardCount).toBe(3);
    expect(SPREAD_CONFIG.three_cards.positions.map((p) => p.key)).toEqual(["past", "present", "future"]);
    expect(SPREAD_CONFIG.three_cards.positions.map((p) => p.label)).toEqual(["Quá khứ", "Hiện tại", "Tương lai"]);
  });

  it("has a version and a type guard", () => {
    expect(SPREAD_CONFIG_VERSION).toBe(1);
    expect(isSpreadType("three_cards")).toBe(true);
    expect(isSpreadType("five_cards")).toBe(false);
  });
});

describe("drawCards", () => {
  it("returns exactly one card for one_card", () => {
    const drawn = drawCards(DECK, "one_card", cryptoRandomSource);
    expect(drawn).toHaveLength(1);
    expect(drawn[0]).toMatchObject({ position: "message", displayOrder: 0 });
  });

  it("returns three distinct cards with ordered positions for three_cards", () => {
    const drawn = drawCards(DECK, "three_cards", cryptoRandomSource);
    expect(drawn.map((d) => d.position)).toEqual(["past", "present", "future"]);
    expect(drawn.map((d) => d.displayOrder)).toEqual([0, 1, 2]);
    expect(new Set(drawn.map((d) => d.cardId)).size).toBe(3);
  });

  it("is a correct Fisher–Yates over the deck for a deterministic source", () => {
    // Với j luôn = 0: mỗi bước i hoán đổi phần tử i với phần tử 0.
    const expected = [...DECK];
    for (let i = expected.length - 1; i > 0; i--) [expected[i], expected[0]] = [expected[0], expected[i]];
    const drawn = drawCards(DECK, "three_cards", zeroSource);
    expect(drawn.map((d) => d.cardId)).toEqual(expected.slice(0, 3));
    expect(drawn.every((d) => d.orientation === "upright")).toBe(true);
  });

  it("maps odd orientation draws to reversed", () => {
    // 77 lần cho shuffle (giá trị 0), sau đó orientation: 1 → reversed.
    const values = [...Array(77).fill(0), 1, 0, 1];
    const drawn = drawCards(DECK, "three_cards", sequenceSource(values));
    expect(drawn.map((d) => d.orientation)).toEqual(["reversed", "upright", "reversed"]);
  });

  it("does not mutate the input deck", () => {
    const copy = [...DECK];
    drawCards(DECK, "three_cards", cryptoRandomSource);
    expect(DECK).toEqual(copy);
  });

  it("throws when the deck is smaller than the spread", () => {
    expect(() => drawCards(["a", "b"], "three_cards", cryptoRandomSource)).toThrow();
  });

  it("is statistically sane over 10 000 CSPRNG draws", () => {
    const seen = new Set<string>();
    let reversed = 0;
    let total = 0;
    for (let n = 0; n < 10_000; n++) {
      const drawn = drawCards(DECK, "three_cards", cryptoRandomSource);
      expect(new Set(drawn.map((d) => d.cardId)).size).toBe(3);
      for (const d of drawn) {
        seen.add(d.cardId);
        total++;
        if (d.orientation === "reversed") reversed++;
      }
    }
    expect(seen.size).toBe(78);
    const ratio = reversed / total;
    expect(ratio).toBeGreaterThanOrEqual(0.48);
    expect(ratio).toBeLessThanOrEqual(0.52);
  });
});
