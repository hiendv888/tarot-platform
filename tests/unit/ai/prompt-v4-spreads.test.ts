// Implements: FR-READ-023, FR-READ-022, FR-READ-024 — prompt (từ v4, giữ ở v5) lấy tên spread, nhóm, mục đích và vai trò vị
// trí từ SPREAD_CONFIG; text SPREAD_CONFIG đi vào prompt được ghim bằng sha256 kèm prompt version (review MINOR-6).
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { INTERPRETATION_INSTRUCTIONS, INTERPRETATION_PROMPT_VERSION, buildInterpretationInput } from "@/modules/ai/prompts/interpretation.prompt";
import type { PromptCard } from "@/modules/ai/types";
import { SPREAD_CONFIG, SPREAD_TYPES, type SpreadType } from "@/modules/reading/spread-config";

function cardsFor(spread: SpreadType): PromptCard[] {
  return SPREAD_CONFIG[spread].positions.map((p, i) => ({
    nameEn: `Card ${i}`, nameVi: `Lá ${i}`, position: p.key, positionLabel: p.label, orientation: i % 2 ? "reversed" : "upright",
    keywords: ["k"], meaning: `Ý nghĩa ${i}.`, imagery: null, topicMeaning: null,
  }));
}

const input = (spread: SpreadType, cardLength = "2 câu, câu đầu là ý chính") =>
  buildInterpretationInput({ question: "Tôi nên chọn hướng nào?", context: null, topic: "career", spreadType: spread, cards: cardsFor(spread), history: [], cardLength });

describe("interpretation prompt spreads (v4 data block, kept in v5)", () => {
  it("bumps the prompt version", () => {
    expect(INTERPRETATION_PROMPT_VERSION).toBe("interpretation-v5");
  });

  it("takes the spread name, group and purpose from SPREAD_CONFIG", () => {
    const s = input("crossroads");
    expect(s).toContain(
      `Kiểu trải bài: ${SPREAD_CONFIG.crossroads.label} (crossroads, nhóm chuyên sâu), 5 lá — ${SPREAD_CONFIG.crossroads.purpose}`,
    );
    expect(input("celtic_cross")).toContain("Kiểu trải bài: Thập tự Celtic (celtic_cross, nhóm chuyên sâu), 10 lá — ");
    expect(input("three_cards")).toContain(`Kiểu trải bài: ${SPREAD_CONFIG.three_cards.label} (three_cards, nhóm nhanh), 3 lá — `);
    expect(input("week_ahead")).toContain("(week_ahead, nhóm nhanh), 4 lá");
  });

  it("describes the role of every position inside the card blocks", () => {
    const s = input("crossroads");
    for (const p of SPREAD_CONFIG.crossroads.positions) expect(s, p.key).toContain(`Vai trò vị trí: ${p.hint}`);
    expect(s).toContain("Cái giá của hướng thứ nhất");
    expect((s.match(/<card /g) ?? []).length).toBe(5);
  });

  it("tells the model how long each card analysis should be, from the budget", () => {
    expect(input("celtic_cross", "2 câu, câu đầu là ý chính")).toContain("Độ dài phân tích mỗi lá: 2 câu, câu đầu là ý chính");
    expect(input("three_cards", "3 câu, câu đầu là ý chính")).toContain("Độ dài phân tích mỗi lá: 3 câu, câu đầu là ý chính");
  });

  it("keeps instructions static and points the per-card length to the data line", () => {
    expect(INTERPRETATION_INSTRUCTIONS).toContain("Độ dài phân tích mỗi lá");
    expect(INTERPRETATION_INSTRUCTIONS).not.toContain("interpretation dài 4–6 câu");
    expect(INTERPRETATION_INSTRUCTIONS).not.toContain("câu, câu đầu là ý chính");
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

/**
 * Text của SPREAD_CONFIG đi vào prompt (tên, nhóm, mục đích, nhãn + mô tả vị trí), JSON thứ tự cố định. Đổi bất kỳ chữ nào
 * ở đây là đổi prompt ⇒ phải bump INTERPRETATION_PROMPT_VERSION (R8) rồi cập nhật hash ghim bên dưới.
 */
function promptSpreadText(config: typeof SPREAD_CONFIG = SPREAD_CONFIG): string {
  return JSON.stringify(
    SPREAD_TYPES.map((key) => ({
      key,
      group: config[key].group,
      label: config[key].label,
      purpose: config[key].purpose,
      positions: config[key].positions.map((p) => ({ key: p.key, label: p.label, hint: p.hint })),
    })),
  );
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** Ghim: prompt version hiện hành + sha256 của text SPREAD_CONFIG nó dùng. */
const PINNED_SPREAD_PROMPT = {
  promptVersion: "interpretation-v5",
  sha256: "a09f92ed0a8595ddc0fbe499acccb87506735b5d58c4427636c61d7ceaaac0fe",
} as const;

describe("SPREAD_CONFIG text pinned to the prompt version", () => {
  it("matches the pinned hash for the current prompt version", () => {
    expect(
      { promptVersion: INTERPRETATION_PROMPT_VERSION, sha256: sha256(promptSpreadText()) },
      "đổi text SPREAD_CONFIG đi vào prompt ⇒ bump INTERPRETATION_PROMPT_VERSION + cập nhật hash trong PINNED_SPREAD_PROMPT",
    ).toEqual(PINNED_SPREAD_PROMPT);
  });

  it("the hash covers every prompt-facing field (a one-word change in a position hint changes it)", () => {
    const base = sha256(promptSpreadText());
    const edited = structuredClone(SPREAD_CONFIG) as unknown as typeof SPREAD_CONFIG;
    (edited.celtic_cross.positions[9] as { hint: string }).hint += " thêm";
    expect(sha256(promptSpreadText(edited))).not.toBe(base);
    const regrouped = structuredClone(SPREAD_CONFIG) as unknown as typeof SPREAD_CONFIG;
    (regrouped.week_ahead as { group: string }).group = "deep";
    expect(sha256(promptSpreadText(regrouped))).not.toBe(base);
  });
});
