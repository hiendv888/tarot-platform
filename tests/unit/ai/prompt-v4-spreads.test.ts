// Implements: FR-READ-023, FR-READ-022 — prompt v4 lấy tên spread, mục đích và vai trò vị trí từ SPREAD_CONFIG.
import { describe, expect, it } from "vitest";
import { INTERPRETATION_INSTRUCTIONS, INTERPRETATION_PROMPT_VERSION, buildInterpretationInput } from "@/modules/ai/prompts/interpretation.prompt";
import type { PromptCard } from "@/modules/ai/types";
import { SPREAD_CONFIG, type SpreadType } from "@/modules/reading/spread-config";

function cardsFor(spread: SpreadType): PromptCard[] {
  return SPREAD_CONFIG[spread].positions.map((p, i) => ({
    nameEn: `Card ${i}`, nameVi: `Lá ${i}`, position: p.key, positionLabel: p.label, orientation: i % 2 ? "reversed" : "upright",
    keywords: ["k"], meaning: `Ý nghĩa ${i}.`, imagery: null, topicMeaning: null,
  }));
}

const input = (spread: SpreadType, cardLength = "2–3 câu") =>
  buildInterpretationInput({ question: "Tôi nên chọn hướng nào?", context: null, topic: "career", spreadType: spread, cards: cardsFor(spread), history: [], cardLength });

describe("interpretation prompt v4", () => {
  it("bumps the prompt version", () => {
    expect(INTERPRETATION_PROMPT_VERSION).toBe("interpretation-v4");
  });

  it("takes the spread name and purpose from SPREAD_CONFIG", () => {
    const s = input("crossroads");
    expect(s).toContain(`Kiểu trải bài: ${SPREAD_CONFIG.crossroads.label} (crossroads), 5 lá`);
    expect(s).toContain(SPREAD_CONFIG.crossroads.purpose);
  });

  it("describes the role of every position inside the card blocks", () => {
    const s = input("crossroads");
    for (const p of SPREAD_CONFIG.crossroads.positions) expect(s, p.key).toContain(`Vai trò vị trí: ${p.hint}`);
    expect(s).toContain("Cái giá của hướng thứ nhất");
    expect((s.match(/<card /g) ?? []).length).toBe(5);
  });

  it("tells the model how long each card analysis should be, from the budget", () => {
    expect(input("celtic_cross", "2–3 câu")).toContain("Độ dài phân tích mỗi lá: 2–3 câu");
    expect(input("three_cards", "4–6 câu")).toContain("Độ dài phân tích mỗi lá: 4–6 câu");
  });

  it("keeps instructions static and points the per-card length to the data line", () => {
    expect(INTERPRETATION_INSTRUCTIONS).toContain("Độ dài phân tích mỗi lá");
    expect(INTERPRETATION_INSTRUCTIONS).not.toContain("interpretation dài 4–6 câu");
    expect(INTERPRETATION_INSTRUCTIONS).not.toContain("Tôi nên chọn hướng nào");
  });

  it("works for all 8 spreads", () => {
    for (const spread of Object.keys(SPREAD_CONFIG) as SpreadType[]) {
      const s = input(spread);
      expect((s.match(/<card /g) ?? []).length, spread).toBe(SPREAD_CONFIG[spread].cardCount);
      expect(s, spread).not.toContain("undefined");
    }
  });
});
