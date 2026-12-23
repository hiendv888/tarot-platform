// Implements: FR-READ-014, FR-READ-022 — follow-up trên reading nhiều lá (review MINOR-2): overall_interpretation không có
// maxLength nên được cắt theo FOLLOW_UP_OVERALL_MAX_CHARS ở ranh giới từ, thêm "…" (giống history cắt 600 ký tự), để hỏi
// tiếp trên Thập tự Celtic không luôn rơi vào TOKEN_BUDGET_EXCEEDED. Chỉ cắt dữ liệu, instructions follow-up không đổi.
import { describe, expect, it } from "vitest";
import { aiConfig, loadConfig } from "@/lib/config";
import { FOLLOW_UP_OVERALL_MAX_CHARS, truncateAtWord } from "@/modules/ai/context-builder";
import { followUpPromptContext } from "@/modules/ai/follow-up-context";
import { FOLLOW_UP_QUESTION_MAX } from "@/modules/ai/schemas";
import { CONTEXT_MAX, QUESTION_MAX } from "@/modules/reading/schemas";
import { buildSnapshot } from "@/modules/reading/snapshot";
import { SPREAD_CONFIG } from "@/modules/reading/spread-config";
import { getCatalog } from "@/modules/tarot";

const ai = aiConfig(
  loadConfig({
    NODE_ENV: "test",
    AI_PROVIDER: "fake",
    DATABASE_URL: "postgresql://unit@localhost/none",
    ANONYMOUS_SESSION_SECRET: "unit-session-secret-not-used-000000000000",
  }),
);
if (!ai.enabled) throw new Error("fake AI config must be enabled");
/** Follow-up dùng trần input chung AI_MAX_INPUT_TOKENS (không nhân theo bậc số lá). */
const FOLLOW_UP_MAX_INPUT_TOKENS = ai.maxInputTokens;

/** Chuỗi đúng `n` ký tự gồm các từ tiếng Việt cách nhau bởi dấu cách. */
function words(n: number, word = "chuyển"): string {
  let s = "";
  while (s.length < n) s += `${word} `;
  return s.slice(0, n - 1) + ".";
}

/** 10 lá tên dài nhất (EN + VI) của deck thật, theo vị trí Thập tự Celtic, chiều ngược. */
function celticRows() {
  const cards = [...getCatalog().cards]
    .sort((a, b) => b.nameEn.length + b.nameVi.length - (a.nameEn.length + a.nameVi.length))
    .slice(0, 10);
  return SPREAD_CONFIG.celtic_cross.positions.map((p, i) => {
    const drawn = { cardId: cards[i].id, position: p.key, orientation: "reversed" as const, displayOrder: i };
    return { position: p.key, orientation: "reversed", displayOrder: i, snapshot: buildSnapshot(cards[i], drawn, "celtic_cross", "love") };
  });
}

const READING_ID = "11111111-1111-4111-8111-111111111111";

describe("truncateAtWord", () => {
  it("leaves text within the limit untouched", () => {
    expect(truncateAtWord("Câu ngắn.", 20)).toBe("Câu ngắn.");
    expect(truncateAtWord("x".repeat(20), 20)).toBe("x".repeat(20));
  });

  it("cuts at the last word boundary, appends … and stays within the limit (code points)", () => {
    const text = words(7000);
    const out = truncateAtWord(text, 2500);
    expect(Array.from(out).length).toBeLessThanOrEqual(2500);
    expect(out.endsWith("…")).toBe(true);
    const kept = out.slice(0, -1);
    expect(text.startsWith(kept)).toBe(true);
    expect(text[kept.length]).toBe(" "); // không cắt giữa một từ
    expect(kept.endsWith(" ")).toBe(false);
  });

  it("hard-cuts a single word longer than the limit", () => {
    const out = truncateAtWord("a".repeat(50), 10);
    expect(out).toBe(`${"a".repeat(9)}…`);
  });
});

describe("follow-up context on a 10-card reading", () => {
  it(`cuts overall_interpretation to ${FOLLOW_UP_OVERALL_MAX_CHARS} chars so the follow-up fits AI_MAX_INPUT_TOKENS`, () => {
    expect(FOLLOW_UP_OVERALL_MAX_CHARS).toBe(2500);
    const overall = words(7000, "hành trình");
    const messages = [1, 2, 3, 4, 5].map((i) => ({
      readingId: READING_ID,
      role: (i % 2 ? "user" : "assistant") as "user" | "assistant",
      content: words(700, `tin${i}`),
      createdAt: new Date(Date.UTC(2026, 11, 20 + i)),
    }));

    const ctx = followUpPromptContext({
      readingId: READING_ID,
      originalQuestion: words(QUESTION_MAX, "câu hỏi"),
      originalContext: words(CONTEXT_MAX, "bối cảnh"),
      cards: celticRows(),
      interpretation: { summary: words(400, "tóm tắt"), overall_interpretation: overall },
      messages,
      question: words(FOLLOW_UP_QUESTION_MAX, "hỏi tiếp"),
      maxInputTokens: FOLLOW_UP_MAX_INPUT_TOKENS,
    });

    expect(ctx.estimatedTokens).toBeLessThanOrEqual(FOLLOW_UP_MAX_INPUT_TOKENS);
    expect(ctx.input.match(/<card /g)).toHaveLength(10);
    const line = ctx.input.split("\n").find((l) => l.startsWith("Luận giải tổng quan: "));
    const shown = line!.slice("Luận giải tổng quan: ".length);
    expect(shown.endsWith("…")).toBe(true);
    expect(Array.from(shown).length).toBeLessThanOrEqual(FOLLOW_UP_OVERALL_MAX_CHARS);
    expect(overall.startsWith(shown.slice(0, -1))).toBe(true);
  });

  it("keeps a short overall_interpretation verbatim", () => {
    const ctx = followUpPromptContext({
      readingId: READING_ID,
      originalQuestion: "Tôi nên làm gì?",
      cards: celticRows(),
      interpretation: { summary: "Tóm tắt.", overall_interpretation: "Các lá nối thành một câu chuyện." },
      messages: [],
      question: "Còn gì nữa?",
      maxInputTokens: FOLLOW_UP_MAX_INPUT_TOKENS,
    });
    expect(ctx.input).toContain("Luận giải tổng quan: Các lá nối thành một câu chuyện.\n");
  });
});
