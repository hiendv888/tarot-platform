// Implements: FR-DECK-014, FR-READ-009
// Trường hợp xấu nhất của grounding v2 với dữ liệu core thật (3 lá dài nhất + imagery + đoạn chủ đề dài tối đa +
// câu hỏi 500 ký tự + 5 tin history 600 ký tự) nằm trong trần input mặc định và giữ đủ 5 tin history
// (FR-READ-006), không FAILED vì TOKEN_BUDGET_EXCEEDED (R6, R7).
import { describe, expect, it } from "vitest";
import core from "@/data/tarot/interpretations/core.json";
import { buildInterpretationContext, HISTORY_LIMIT, HISTORY_MESSAGE_MAX_CHARS } from "@/modules/ai/context-builder";
import type { PromptCard, PromptMessage } from "@/modules/ai/types";

const DEFAULT_MAX_INPUT_TOKENS = 4500; // lib/config AI_MAX_INPUT_TOKENS mặc định (A4, INPUT 2026-12-23)
const TOPIC_MAX_CHARS = 450; // crawler/topics.py MAX_CHARS
const QUESTION_MAX_CHARS = 500; // FR-DRAW-005

type CoreCard = { keywords: Record<"upright" | "reversed", string[] | null>; meaning: Record<"upright" | "reversed", string | null>; imagery: string | null };

describe("grounding v2 token budget", () => {
  it("fits the worst-case three-card prompt from real core content and keeps all history within the default budget", () => {
    const cards = Object.entries((core as { cards: Record<string, CoreCard> }).cards)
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

    const history: PromptMessage[] = Array.from({ length: HISTORY_LIMIT }, (_, i) => ({
      role: "user",
      content: "y".repeat(HISTORY_MESSAGE_MAX_CHARS),
      createdAt: new Date(Date.UTC(2026, 11, 1 + i)),
    }));
    const ctx = buildInterpretationContext({
      question: "q".repeat(QUESTION_MAX_CHARS),
      topic: "finance",
      spreadType: "three_cards",
      cards,
      history,
      maxInputTokens: DEFAULT_MAX_INPUT_TOKENS,
    });

    expect(ctx.estimatedTokens).toBeLessThanOrEqual(DEFAULT_MAX_INPUT_TOKENS);
    expect(ctx.historyUsed).toBe(HISTORY_LIMIT);
  });
});
