// Implements: FR-DECK-014, FR-READ-009, FR-READ-020, FR-READ-021
// Trường hợp xấu nhất của prompt interpretation-v3 với dữ liệu core thật (3 lá dài nhất + imagery + đoạn chủ đề dài
// tối đa + câu hỏi 500 ký tự + bối cảnh 500 ký tự): không history thì vừa trần input mặc định; có 5 tin history
// 600 ký tự thì history bị cắt từ tin cũ nhất, câu hỏi và bối cảnh giữ nguyên, không FAILED vì
// TOKEN_BUDGET_EXCEEDED (R6, R7, DESIGN §10).
import { describe, expect, it } from "vitest";
import core from "@/data/tarot/interpretations/core.json";
import { buildInterpretationContext, HISTORY_LIMIT, HISTORY_MESSAGE_MAX_CHARS } from "@/modules/ai/context-builder";
import type { PromptCard, PromptMessage } from "@/modules/ai/types";

const DEFAULT_MAX_INPUT_TOKENS = 4500; // lib/config AI_MAX_INPUT_TOKENS mặc định (A4, INPUT 2026-12-23)
const TOPIC_MAX_CHARS = 450; // crawler/topics.py MAX_CHARS
const QUESTION_MAX_CHARS = 500; // FR-DRAW-005
const CONTEXT_MAX_CHARS = 500; // FR-READ-020

type CoreCard = { keywords: Record<"upright" | "reversed", string[] | null>; meaning: Record<"upright" | "reversed", string | null>; imagery: string | null };

function worstCaseCards(): PromptCard[] {
  return Object.entries((core as { cards: Record<string, CoreCard> }).cards)
    .flatMap(([slug, c]) =>
      (["upright", "reversed"] as const).map((o) => ({
        slug,
        o,
        keywords: c.keywords[o] ?? [],
        meaning: c.meaning[o] ?? "",
        imagery: c.imagery ?? "",
      })),
    )
    .sort((a, b) => b.meaning.length + b.imagery.length + b.keywords.join(", ").length - (a.meaning.length + a.imagery.length + a.keywords.join(", ").length))
    .slice(0, 3)
    .map((c, i): PromptCard => ({
      nameEn: c.slug,
      nameVi: c.slug,
      position: ["past", "present", "future"][i],
      positionLabel: ["Quá khứ", "Hiện tại", "Tương lai"][i],
      orientation: c.o,
      keywords: c.keywords,
      meaning: c.meaning,
      imagery: c.imagery,
      topicMeaning: "x".repeat(TOPIC_MAX_CHARS),
    }));
}

const question = "q".repeat(QUESTION_MAX_CHARS);
const context = "c".repeat(CONTEXT_MAX_CHARS);

describe("interpretation-v3 token budget", () => {
  it("fits the worst-case three-card prompt with a 500-char question and a 500-char context, no history, within the default budget", () => {
    const ctx = buildInterpretationContext({
      question,
      context,
      topic: "finance",
      spreadType: "three_cards",
      cards: worstCaseCards(),
      history: [],
      maxInputTokens: DEFAULT_MAX_INPUT_TOKENS,
    });
    expect(ctx.estimatedTokens).toBeLessThanOrEqual(DEFAULT_MAX_INPUT_TOKENS);
    expect(ctx.input).toContain(question);
    expect(ctx.input).toContain(context);
  });

  it("with 5 long history messages, drops history from the oldest and never cuts the question or the context", () => {
    const history: PromptMessage[] = Array.from({ length: HISTORY_LIMIT }, (_, i) => ({
      role: "user",
      content: `[h${i + 1}]` + "y".repeat(HISTORY_MESSAGE_MAX_CHARS - 4),
      createdAt: new Date(Date.UTC(2026, 11, 1 + i)),
    }));
    const ctx = buildInterpretationContext({
      question,
      context,
      topic: "finance",
      spreadType: "three_cards",
      cards: worstCaseCards(),
      history,
      maxInputTokens: DEFAULT_MAX_INPUT_TOKENS,
    });
    expect(ctx.estimatedTokens).toBeLessThanOrEqual(DEFAULT_MAX_INPUT_TOKENS);
    expect(ctx.historyUsed).toBeGreaterThanOrEqual(1);
    expect(ctx.historyUsed).toBeLessThanOrEqual(HISTORY_LIMIT);
    // Tin còn lại là các tin MỚI nhất.
    expect(ctx.input).toContain(`[h${HISTORY_LIMIT}]`);
    if (ctx.historyUsed < HISTORY_LIMIT) expect(ctx.input).not.toContain("[h1]");
    expect(ctx.input).toContain(question);
    expect(ctx.input).toContain(context);
  });
});
