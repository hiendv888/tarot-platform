// Implements: FR-OPS-007, FR-READ-024
// Đếm số từ nội dung AI viết của một luận giải (ghi vào outputs.jsonl, judge-input.jsonl để người chấm khỏi tự đếm,
// và vào bảng số từ của báo cáo) cùng mục tiêu số từ theo số lá của FR-READ-024. Hàm thuần, không I/O.
import type { Interpretation } from "@/modules/ai/prompts/output.schema";

/** Token có ít nhất một chữ hoặc số; token chỉ gồm dấu câu ("—", "…") không phải là từ. */
const WORD = /[\p{L}\p{N}]/u;

/** Số từ của một đoạn văn: tách theo khoảng trắng (tiếng Việt: mỗi âm tiết là một từ). */
export function countWords(text: string): number {
  return text.split(/\s+/u).filter((token) => WORD.test(token)).length;
}

/**
 * Tổng số từ AI viết: summary, mọi `cards_analysis[].interpretation`, overall, positive_aspects, challenges, advice,
 * reflection_questions. Không tính tên lá, vị trí, chiều, hay `disclaimer` của output v2 cũ (UI hiển thị câu cố định).
 */
export function interpretationWordCount(output: Interpretation): number {
  const texts = [
    output.summary,
    ...output.cards_analysis.map((card) => card.interpretation),
    output.overall_interpretation,
    ...output.positive_aspects,
    ...output.challenges,
    output.advice,
    ...output.reflection_questions,
  ];
  return texts.reduce((sum, text) => sum + countWords(text), 0);
}

export type WordTarget = {
  /** "3 lá" — nhãn hiển thị theo số lá thật của trải bài. */
  label: string;
  target: number;
  /** true: mục tiêu là trần "≤ ~N" (4–6 lá, 7–10 lá); false: "khoảng N". */
  ceiling: boolean;
  /** Khoảng ±20% quanh mục tiêu: mức 5 của `length_fit` (rubric-v2). */
  min: number;
  max: number;
};

/** Sai lệch cho phép quanh mục tiêu ở mức 5 của `length_fit`. */
export const WORD_TARGET_TOLERANCE = 0.2;

/** Mục tiêu tổng số từ theo số lá (FR-READ-024): 1 lá ~250, 3 lá ~450, 4–6 lá ≤ ~550, 7–10 lá ≤ ~700. */
export function wordTarget(cardCount: number): WordTarget {
  const [target, ceiling] = cardCount <= 1 ? [250, false] : cardCount <= 3 ? [450, false] : cardCount <= 6 ? [550, true] : [700, true];
  return {
    label: `${cardCount} lá`,
    target,
    ceiling,
    min: Math.round(target * (1 - WORD_TARGET_TOLERANCE)),
    max: Math.round(target * (1 + WORD_TARGET_TOLERANCE)),
  };
}
