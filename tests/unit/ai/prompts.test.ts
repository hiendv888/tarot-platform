// Implements: FR-READ-007, FR-READ-012, FR-READ-017, FR-READ-018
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
