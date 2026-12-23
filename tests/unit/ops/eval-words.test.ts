// Implements: FR-OPS-007, FR-READ-024 — đếm tổng số từ nội dung AI viết (đưa vào judge-input/outputs để người chấm
// không tự đếm) và mục tiêu số từ theo số lá của trải bài. Hàm thuần, dữ liệu giả.
import { describe, expect, it } from "vitest";
import type { Interpretation } from "@/modules/ai/prompts/output.schema";
import { countWords, interpretationWordCount, wordTarget } from "@/scripts/eval/words";

describe("countWords", () => {
  it("splits on any whitespace", () => {
    expect(countWords("")).toBe(0);
    expect(countWords("   \n\t ")).toBe(0);
    expect(countWords("Bạn đang  đứng\ttrước\nmột ngã rẽ.")).toBe(7);
  });

  it("does not count tokens made only of punctuation", () => {
    expect(countWords("Hiện tại — The Tower (ngược): 3 bước.")).toBe(7);
    expect(countWords("- … – !")).toBe(0);
  });
});

const output: Interpretation = {
  summary: "Một hai ba.",
  cards_analysis: [
    { card_name: "The Star Upright Long", position: "past", orientation: "upright", interpretation: "Bốn năm sáu bảy." },
    { card_name: "Death", position: "present", orientation: "reversed", interpretation: "Tám chín." },
  ],
  overall_interpretation: "Mười mười một.",
  positive_aspects: ["Tốt một.", "Tốt hai."],
  challenges: ["Khó."],
  advice: "Làm ngay hôm nay.",
  reflection_questions: ["Bạn muốn gì?", "Vì sao?"],
};

describe("interpretationWordCount", () => {
  it("sums summary, every card interpretation, overall, positives, challenges, advice and reflection questions", () => {
    expect(interpretationWordCount(output)).toBe(3 + 4 + 2 + 3 + 4 + 1 + 4 + 5);
  });

  it("ignores card names, positions, orientations and the legacy v2 disclaimer", () => {
    const legacy = { ...output, disclaimer: "Nội dung chỉ mang tính tham khảo, không thay thế chuyên gia." } as Interpretation;
    expect(interpretationWordCount(legacy)).toBe(26);
  });
});

describe("wordTarget (FR-READ-024)", () => {
  it("targets ~250 words for one card and ~450 for three, with a ±20% band", () => {
    expect(wordTarget(1)).toEqual({ label: "1 lá", target: 250, ceiling: false, min: 200, max: 300 });
    expect(wordTarget(3)).toEqual({ label: "3 lá", target: 450, ceiling: false, min: 360, max: 540 });
  });

  it("caps 4–6 cards at ~550 and 7–10 cards at ~700 words", () => {
    for (const n of [4, 5, 6]) expect(wordTarget(n)).toMatchObject({ label: `${n} lá`, target: 550, ceiling: true, min: 440, max: 660 });
    for (const n of [7, 10]) expect(wordTarget(n)).toMatchObject({ label: `${n} lá`, target: 700, ceiling: true, min: 560, max: 840 });
  });
});
