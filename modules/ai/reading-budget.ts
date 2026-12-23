// Implements: FR-READ-022, FR-READ-024 — ngân sách luận giải lần đầu theo số lá (trải bài chuyên sâu, INPUT 2026-12-23).
// Env (AI_MAX_INPUT_TOKENS, OPENAI_MAX_OUTPUT_TOKENS_READING, OPENAI_TIMEOUT_MS_READING) là núm DUY NHẤT: mỗi bậc nhân
// hệ số trên base, nên hạ env khi có sự cố chi phí là hạ mọi bậc (không có sàn tối thiểu theo bậc).
//   1–3 lá  : ×1 tất cả (y hệt v3), mỗi lá 3 câu.
//   4–6 lá  : input ×1.6, output ×1, timeout ×1, mỗi lá 2–3 câu.
//   7–10 lá : input ×2.2, output ×1.6, timeout ×2 (không quá ngân sách provider), mỗi lá 2 câu.
// Độ dài mỗi lá theo prompt interpretation-v5 gọn (FR-READ-024): câu đầu luôn là ý chính của lá, đứng riêng được (UI hiển
// thị riêng câu đầu). Chuỗi cardLength đi vào dòng "Độ dài phân tích mỗi lá" của prompt — đổi chuỗi là đổi prompt (R8).
// Trần output phải khớp timeout theo throughput đo thật ~45 token/s (Preview gpt-6.2-sol 2026-12-23: Thập tự Celtic
// 2017 token / 46 s, Ngã rẽ 1416 / 30 s): mặc định 7–10 lá 4000 token ≤ 110 s × 45. Attempt thứ hai (kể cả 7–10 lá)
// chỉ chạy khi còn đủ thời gian trước deadline của ngân sách provider (attempt-deadline.ts).
import { attemptsWithin } from "./retry";

export type BudgetBase = { maxInputTokens: number; maxOutputTokens: number; timeoutMs: number };
export type ReadingBudget = BudgetBase & { maxAttempts: number; cardLength: string };

type Tier = { maxCards: number; input: number; output: number; timeout: number; cardLength: string };

const TIERS: readonly Tier[] = [
  { maxCards: 3, input: 1, output: 1, timeout: 1, cardLength: "3 câu, câu đầu là ý chính" },
  { maxCards: 6, input: 1.6, output: 1, timeout: 1, cardLength: "2–3 câu, câu đầu là ý chính" },
  { maxCards: Infinity, input: 2.2, output: 1.6, timeout: 2, cardLength: "2 câu, câu đầu là ý chính" },
];

/**
 * Trần số attempt luôn cho phép một lần thử lại; attempt đó chỉ chạy khi deadline còn đủ (FR-READ-022 review fix:
 * 10 lá từng chỉ có 1 attempt nên bị validator từ chối ở giây 46 là FAILED luôn). Khi attempt đủ dài vừa ngân sách
 * nhiều hơn (timeout ngắn), giữ số attempt tĩnh như cũ.
 */
const MIN_INTERPRET_ATTEMPTS = 2;

const tierFor = (cardCount: number): Tier => TIERS.find((t) => cardCount <= t.maxCards) ?? TIERS[TIERS.length - 1];

/** Độ dài phân tích mỗi lá theo số lá — cùng bảng bậc với `readingBudget`. */
export function cardLengthFor(cardCount: number): string {
  return tierFor(cardCount).cardLength;
}

export function readingBudget(cardCount: number, base: BudgetBase, providerBudgetMs: number): ReadingBudget {
  const tier = tierFor(cardCount);
  const timeoutMs = Math.min(Math.round(base.timeoutMs * tier.timeout), providerBudgetMs);
  return {
    maxInputTokens: Math.round(base.maxInputTokens * tier.input),
    maxOutputTokens: Math.round(base.maxOutputTokens * tier.output),
    timeoutMs,
    maxAttempts: Math.max(MIN_INTERPRET_ATTEMPTS, attemptsWithin(providerBudgetMs, timeoutMs)),
    cardLength: tier.cardLength,
  };
}
