// Implements: FR-READ-022 — ngân sách luận giải lần đầu theo số lá (trải bài chuyên sâu, INPUT 2026-12-23).
// 1–3 lá giữ nguyên cấu hình v3; 4–6 lá tăng trần input/output, mỗi lá ngắn lại; 7–10 lá (Thập tự Celtic) một attempt
// dài với trần lớn nhất. Số attempt luôn suy ra sao cho attempts × timeout + backoff ≤ ngân sách provider của route.
import { attemptsWithin } from "./retry";

export type BudgetBase = { maxInputTokens: number; maxOutputTokens: number; timeoutMs: number };
export type ReadingBudget = BudgetBase & { maxAttempts: number; cardLength: string };

type Tier = { maxCards: number; minInput: number; minOutput: number; minTimeoutMs: number; cardLength: string };

const TIERS: readonly Tier[] = [
  { maxCards: 3, minInput: 0, minOutput: 0, minTimeoutMs: 0, cardLength: "4–6 câu" },
  { maxCards: 6, minInput: 7000, minOutput: 3500, minTimeoutMs: 0, cardLength: "3–4 câu" },
  { maxCards: Infinity, minInput: 10_000, minOutput: 5000, minTimeoutMs: 110_000, cardLength: "2–3 câu" },
];

export function readingBudget(cardCount: number, base: BudgetBase, providerBudgetMs: number): ReadingBudget {
  const tier = TIERS.find((t) => cardCount <= t.maxCards) ?? TIERS[TIERS.length - 1];
  const timeoutMs = Math.min(Math.max(base.timeoutMs, tier.minTimeoutMs), providerBudgetMs);
  return {
    maxInputTokens: Math.max(base.maxInputTokens, tier.minInput),
    maxOutputTokens: Math.max(base.maxOutputTokens, tier.minOutput),
    timeoutMs,
    maxAttempts: attemptsWithin(providerBudgetMs, timeoutMs),
    cardLength: tier.cardLength,
  };
}
