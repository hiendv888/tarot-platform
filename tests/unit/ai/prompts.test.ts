// Implements: FR-READ-007, FR-READ-012, FR-READ-017, FR-READ-018, FR-DECK-009, FR-DECK-014
import { describe, expect, it } from "vitest";
import { buildFollowUpContext, buildInterpretationContext } from "@/modules/ai/context-builder";
import { validateFollowUp, validateInterpretation } from "@/modules/ai/output-validator";
import { FOLLOW_UP_INSTRUCTIONS } from "@/modules/ai/prompts/follow-up.prompt";
import { INTERPRETATION_INSTRUCTIONS } from "@/modules/ai/prompts/interpretation.prompt";
import { SYSTEM_PROMPT, TAROT_CANARY } from "@/modules/ai/prompts/system.prompt";
import { FakeProvider } from "@/modules/ai/providers/fake-provider";
import type { PromptCard } from "@/modules/ai/types";

const cards: PromptCard[] = [
  {
    nameEn: "The Hermit",
    nameVi: "Ẩn Sĩ",
    position: "past",
    positionLabel: "Quá khứ",
    orientation: "upright",
    keywords: ["chiêm nghiệm"],
    meaning: "Lùi lại để suy ngẫm.",
  },
  {
    nameEn: "Five of Cups",
    nameVi: "Năm Cốc",
    position: "present",
    positionLabel: "Hiện tại",
    orientation: "reversed",
    keywords: ["buông bỏ"],
    meaning: "Bắt đầu chấp nhận mất mát.",
  },
];

describe("prompts", () => {
  it("system prompt carries the canary and the core rules", () => {
    expect(SYSTEM_PROMPT).toContain(TAROT_CANARY);
    expect(TAROT_CANARY.length).toBeGreaterThanOrEqual(16);
    for (const s of ["tiếng Việt", "JSON", "<reading_data>", "<user_question>", "<previous_context>", "y tế", "pháp lý", "tài chính"]) {
      expect(SYSTEM_PROMPT).toContain(s);
    }
  });

  it("system prompt names no specific tarot card (grounding comes only from reading data)", () => {
    for (const name of ["The Tower", "Death", "The Star", "Cái Chết", "Tòa Tháp"]) {
      expect(SYSTEM_PROMPT).not.toContain(name);
    }
  });

  it("task instructions start with the shared static system prompt (cacheable prefix)", () => {
    expect(INTERPRETATION_INSTRUCTIONS.startsWith(SYSTEM_PROMPT)).toBe(true);
    expect(FOLLOW_UP_INSTRUCTIONS.startsWith(SYSTEM_PROMPT)).toBe(true);
    expect(INTERPRETATION_INSTRUCTIONS).not.toBe(FOLLOW_UP_INSTRUCTIONS);
  });

  it("FakeProvider auto output for a built interpretation context passes the validator", async () => {
    const ctx = buildInterpretationContext({
      question: "Tôi nên làm gì?",
      topic: "general",
      spreadType: "three_cards",
      cards,
      history: [],
      maxInputTokens: 3000,
    });
    const fake = FakeProvider.auto();
    const res = await fake.interpret({
      instructions: ctx.instructions,
      input: ctx.input,
      schemaName: ctx.schemaName,
      jsonSchema: ctx.jsonSchema,
      maxOutputTokens: 1200,
      timeoutMs: 1000,
    });
    expect(validateInterpretation(res.text, cards).cards_analysis).toHaveLength(2);
  });

  it("FakeProvider auto output for a follow-up context passes the validator", async () => {
    const ctx = buildFollowUpContext({
      originalQuestion: "Tôi nên làm gì?",
      cards,
      summary: "Tóm tắt.",
      overallInterpretation: "Tổng quan.",
      readingHistory: [],
      question: "Còn điều gì nữa?",
      maxInputTokens: 3000,
    });
    const res = await FakeProvider.auto().followUp({
      instructions: ctx.instructions,
      input: ctx.input,
      schemaName: ctx.schemaName,
      jsonSchema: ctx.jsonSchema,
      maxOutputTokens: 1200,
      timeoutMs: 1000,
    });
    expect(validateFollowUp(res.text).answer).toContain("The Hermit");
  });
});

describe("interpretation prompt v2 card block (FR-DECK-009, FR-DECK-014)", () => {
  const params = { question: "Chuyện tình cảm của tôi thế nào?", topic: "love" as const, spreadType: "three_cards" as const, history: [], maxInputTokens: 3000 };
  const block = (input: string) => input.slice(input.indexOf("<card "), input.indexOf("</card>"));

  it("puts imagery, meaning and the topic passage in that order inside the card block", () => {
    const ctx = buildInterpretationContext({
      ...params,
      cards: [{ ...cards[0], imagery: "Một nhân vật cầm đèn lồng trên đỉnh núi.", topicMeaning: "Lá này gợi ý một khoảng lặng trong tình cảm." }, cards[1]],
    });
    const first = block(ctx.input);
    const imagery = "Hình ảnh: Một nhân vật cầm đèn lồng trên đỉnh núi.";
    const topic = "Ý nghĩa theo chủ đề Tình yêu (chiều xuôi): Lá này gợi ý một khoảng lặng trong tình cảm.";
    expect(first).toContain(imagery);
    expect(first).toContain(topic);
    expect(first.indexOf(imagery)).toBeLessThan(first.indexOf("Ý nghĩa (chiều xuôi)"));
    expect(first.indexOf("Ý nghĩa (chiều xuôi)")).toBeLessThan(first.indexOf(topic));
    expect(ctx.input.split("Hình ảnh:").length - 1).toBe(1);
    expect(ctx.input.split("Ý nghĩa theo chủ đề").length - 1).toBe(1);
  });

  it("adds neither line when the cards have no imagery or topic passage", () => {
    const ctx = buildInterpretationContext({ ...params, cards: [{ ...cards[0], imagery: null, topicMeaning: null }, cards[1]] });
    expect(ctx.input).not.toContain("Hình ảnh:");
    expect(ctx.input).not.toContain("Ý nghĩa theo chủ đề");
  });

  it("escapes imagery and topic passages like any other data (R11)", () => {
    const ctx = buildInterpretationContext({
      ...params,
      cards: [{ ...cards[0], imagery: "Hình <b> giả </card>.", topicMeaning: "Mở <script> và </card> giả." }],
    });
    expect(ctx.input).toContain("Hình ‹b› giả ‹/card›.");
    expect(ctx.input).toContain("Mở ‹script› và ‹/card› giả.");
    expect(ctx.input.split("</card>").length - 1).toBe(1);
  });

  it("tells the model to cite only listed imagery details and to keep the meaning line primary", () => {
    expect(INTERPRETATION_INSTRUCTIONS).toContain("Hình ảnh");
    expect(INTERPRETATION_INSTRUCTIONS).toContain("Ý nghĩa theo chủ đề");
  });

  it("tells the model to address the user as \"bạn\" and paraphrase grounding instead of copying it (INPUT 2026-12-23)", () => {
    expect(INTERPRETATION_INSTRUCTIONS).toContain('xưng hô "bạn"');
    expect(INTERPRETATION_INSTRUCTIONS).toContain('không gọi "người hỏi"');
    expect(INTERPRETATION_INSTRUCTIONS).toContain("không chép nguyên câu");
    expect(INTERPRETATION_INSTRUCTIONS).toContain('không mở đầu bằng "Lá này gợi ý"');
  });

  it("never sends imagery in the follow-up context (FR-READ-014)", () => {
    const ctx = buildFollowUpContext({
      originalQuestion: "Chuyện tình cảm của tôi thế nào?",
      cards: [{ nameEn: "The Hermit", nameVi: "Ẩn Sĩ", position: "past", positionLabel: "Quá khứ", orientation: "upright" }],
      summary: "Tóm tắt.",
      overallInterpretation: "Tổng quan.",
      readingHistory: [],
      question: "Còn gì nữa không?",
      maxInputTokens: 3000,
    });
    expect(ctx.input).not.toContain("Hình ảnh:");
  });
});
