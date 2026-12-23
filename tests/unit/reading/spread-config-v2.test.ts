// Implements: FR-DRAW-010, FR-DRAW-011 — spread config v2: 8 spread chia nhóm nhanh/chuyên sâu, mô tả vị trí.
import { describe, expect, it } from "vitest";
import { drawCards } from "@/modules/reading/draw-engine";
import { cryptoRandomSource } from "@/modules/reading/random";
import { SPREAD_CONFIG, SPREAD_CONFIG_VERSION, SPREAD_TYPES, isSpreadType, spreadsByGroup } from "@/modules/reading/spread-config";
import { preferencesPatchSchema } from "@/modules/user/preferences";

const DECK = Array.from({ length: 78 }, (_, i) => `c${i}`);

describe("spread config v2", () => {
  it("is version 2 with 8 spreads in two groups", () => {
    expect(SPREAD_CONFIG_VERSION).toBe(2);
    expect(SPREAD_TYPES).toEqual([
      "one_card", "three_cards", "week_ahead", "five_cards", "crossroads", "untangle", "relationship", "celtic_cross",
    ]);
    expect(spreadsByGroup("quick")).toEqual(["one_card", "three_cards", "week_ahead"]);
    expect(spreadsByGroup("deep")).toEqual(["five_cards", "crossroads", "untangle", "relationship", "celtic_cross"]);
  });

  it.each(SPREAD_TYPES)("%s has consistent positions and copy", (type) => {
    const s = SPREAD_CONFIG[type];
    expect(s.positions).toHaveLength(s.cardCount);
    expect(new Set(s.positions.map((p) => p.key)).size).toBe(s.cardCount);
    for (const p of s.positions) {
      expect(p.key).toMatch(/^[a-z][a-z0-9_]*$/);
      expect(p.label.trim()).not.toBe("");
      expect(p.hint.trim()).not.toBe("");
    }
    expect(s.label.trim()).not.toBe("");
    expect(s.purpose.trim()).not.toBe("");
    expect(["row", "grid", "celtic_cross"]).toContain(s.layout);
  });

  it("keeps the v1 spreads unchanged (readings đã lưu vẫn đọc được)", () => {
    expect(SPREAD_CONFIG.one_card.positions.map((p) => [p.key, p.label])).toEqual([["message", "Thông điệp"]]);
    expect(SPREAD_CONFIG.three_cards.positions.map((p) => [p.key, p.label])).toEqual([
      ["past", "Quá khứ"], ["present", "Hiện tại"], ["future", "Tương lai"],
    ]);
  });

  it("defines the Celtic Cross with Waite's 10 positions in order", () => {
    const s = SPREAD_CONFIG.celtic_cross;
    expect(s.cardCount).toBe(10);
    expect(s.group).toBe("deep");
    expect(s.layout).toBe("celtic_cross");
    expect(s.positions.map((p) => p.key)).toEqual([
      "present", "challenge", "crown", "foundation", "recent_past", "near_future", "self", "environment", "hopes_fears", "outcome",
    ]);
  });

  it("defines crossroads with two paths and the cost of each", () => {
    expect(SPREAD_CONFIG.crossroads.positions.map((p) => p.key)).toEqual(["now", "path_a", "cost_a", "path_b", "cost_b"]);
    expect(SPREAD_CONFIG.relationship.cardCount).toBe(6);
    expect(SPREAD_CONFIG.untangle.cardCount).toBe(4);
    expect(SPREAD_CONFIG.week_ahead.cardCount).toBe(4);
    expect(SPREAD_CONFIG.five_cards.positions.map((p) => p.key)).toEqual(["situation", "obstacle", "external", "advice", "outcome"]);
  });

  it("rejects unknown spread types", () => {
    expect(isSpreadType("celtic_cross")).toBe(true);
    expect(isSpreadType("custom")).toBe(false);
  });

  it("draws 10 distinct cards for the Celtic Cross every time (CSPRNG)", () => {
    for (let n = 0; n < 2_000; n++) {
      const drawn = drawCards(DECK, "celtic_cross", cryptoRandomSource);
      expect(drawn).toHaveLength(10);
      expect(new Set(drawn.map((d) => d.cardId)).size).toBe(10);
      expect(drawn.map((d) => d.displayOrder)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    }
  });

  it("accepts every spread as defaultSpread preference", () => {
    expect(preferencesPatchSchema.safeParse({ defaultSpread: "celtic_cross" }).success).toBe(true);
    expect(preferencesPatchSchema.safeParse({ defaultSpread: "custom" }).success).toBe(false);
  });
});
