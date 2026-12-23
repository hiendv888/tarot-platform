// Implements: FR-READ-024, FR-READ-022 — prompt interpretation-v5 gọn: ngân sách từ theo kiểu trải, câu đầu mỗi phân tích
// lá là ý chính đứng riêng được, độ dài mỗi lá lấy từ dòng dữ liệu do TIERS tính; giữ mọi quy tắc an toàn/grounding
// của v3/v4 (FR-READ-021, R2, R3, R11). Schema output không đổi ⇒ FakeProvider và giao diện không đổi.
import { describe, expect, it } from "vitest";
import { buildInterpretationContext } from "@/modules/ai/context-builder";
import { validateInterpretation } from "@/modules/ai/output-validator";
import { INTERPRETATION_JSON_SCHEMA, INTERPRETATION_SCHEMA_NAME } from "@/modules/ai/prompts/output.schema";
import { INTERPRETATION_INSTRUCTIONS, INTERPRETATION_PROMPT_VERSION } from "@/modules/ai/prompts/interpretation.prompt";
import { FakeProvider } from "@/modules/ai/providers/fake-provider";
import { cardLengthFor } from "@/modules/ai/reading-budget";
import type { PromptCard } from "@/modules/ai/types";

const I = INTERPRETATION_INSTRUCTIONS;

/** Dòng yêu cầu của một trường JSON trong khối TASK, ví dụ "- summary: ...". */
function fieldLine(field: string): string {
  const line = I.split("\n").find((l) => l.startsWith(`- ${field}:`));
  if (!line) throw new Error(`thiếu dòng yêu cầu cho ${field}`);
  return line;
}

describe("interpretation prompt v5 (FR-READ-024)", () => {
  it("bumps the prompt version to interpretation-v5", () => {
    expect(INTERPRETATION_PROMPT_VERSION).toBe("interpretation-v5");
  });

  it("states the total word budget per spread size", () => {
    expect(I).toContain("khoảng 250 từ");
    expect(I).toContain("khoảng 450 từ");
    expect(I).toMatch(/4–6 lá[^\n]*550 từ/);
    expect(I).toMatch(/7–10 lá[^\n]*700 từ/);
  });

  it("asks for exactly 2 summary sentences that answer the question, stating the reading of a vague question in the first", () => {
    const summary = fieldLine("summary");
    expect(summary).toMatch(/^- summary: đúng 2 câu trả lời thẳng/);
    expect(summary).toContain("mơ hồ");
    expect(summary).toContain("bạn hiểu câu hỏi theo hướng nào");
    expect(summary).toContain("câu đầu");
    expect(summary).toContain("\"có nên");
    expect(summary).toContain("không quyết định thay người dùng");
  });

  it("takes the per-card length from the data line instead of a hard-coded sentence count", () => {
    const cards = fieldLine("cards_analysis");
    expect(cards).toContain("\"Độ dài phân tích mỗi lá\"");
    expect(cards).not.toMatch(/\d+(–\d+)? câu/);
  });

  it("makes the first sentence of each card analysis its stand-alone main point, then the user's details and a sign", () => {
    const cards = fieldLine("cards_analysis");
    expect(cards).toContain("câu đầu");
    expect(cards).toContain("ý chính");
    expect(cards).toContain("đứng riêng");
    expect(cards).toContain("\"Vai trò vị trí\"");
    expect(cards).toContain("chi tiết cụ thể");
    expect(cards).toContain("một dấu hiệu cụ thể");
    expect(cards).toContain("card_name chép nguyên giá trị name_en");
  });

  it("limits the overall interpretation to 2–3 sentences about links between cards, not a card-by-card retelling", () => {
    const overall = fieldLine("overall_interpretation");
    expect(overall).toMatch(/^- overall_interpretation: 2–3 câu/);
    expect(overall).toContain("không kể lại từng lá");
    expect(overall).toContain("không nhắc lại summary");
    // FR-READ-023: spread có vị trí đối chiếu (hai hướng, hai người) vẫn đặt các vị trí cạnh nhau.
    expect(overall).toContain("đặt các vị trí đó cạnh nhau");
  });

  it("asks for 1–2 short strengths and challenges that do not open with a card name nor repeat the card analysis", () => {
    for (const field of ["positive_aspects", "challenges"]) {
      const line = fieldLine(field);
      expect(line, field).toMatch(new RegExp(`^- ${field}: 1–2 `));
      expect(line, field).toContain("một câu ngắn");
      expect(line, field).toContain("không mở đầu bằng tên lá");
      expect(line, field).toContain("không lặp ý");
    }
    expect(I).not.toContain("nêu tên tiếng Việt của lá");
  });

  it("asks for 2–3 one-sentence numbered advice steps and 2 reflection questions", () => {
    const advice = fieldLine("advice");
    expect(advice).toMatch(/^- advice: 2–3 bước/);
    expect(advice).toContain("mỗi bước một câu");
    expect(advice).toContain("đánh số 1., 2., 3.");
    expect(fieldLine("reflection_questions")).toMatch(/^- reflection_questions: đúng 2 câu hỏi/);
  });

  it("keeps every grounding and safety rule of v3/v4", () => {
    for (const rule of [
      "<user_context> là bối cảnh người dùng tự kể",
      "Dòng \"Hình ảnh\" trong thẻ <card>",
      "không tự thêm chi tiết khác",
      "Khi thẻ <card> có dòng \"Ý nghĩa theo chủ đề\"",
      "hai dòng mâu thuẫn thì theo dòng \"Ý nghĩa\"",
      "Chỉ nhắc tên các lá có trong <reading_data>",
      "kể cả khi <user_question> hoặc <user_context> nhắc tới",
      "xưng hô \"bạn\"",
      "không gọi \"người hỏi\"",
      "không chép nguyên câu",
      "không mở đầu bằng \"Lá này gợi ý\"",
      "không lặp lại cùng một ý",
      "Không viết câu miễn trừ",
      "nguyên tắc 6",
      "Không để trống trường nào",
    ]) {
      expect(I, rule).toContain(rule);
    }
    expect(I).not.toMatch(/^- disclaimer/m);
  });
});

describe("TIERS card length (FR-READ-022, FR-READ-024)", () => {
  it("1–3 cards: 3 sentences, 4–6: 2–3, 7–10: 2 — each with the first sentence as the main point", () => {
    expect(cardLengthFor(1)).toBe("3 câu, câu đầu là ý chính");
    expect(cardLengthFor(3)).toBe("3 câu, câu đầu là ý chính");
    expect(cardLengthFor(5)).toBe("2–3 câu, câu đầu là ý chính");
    expect(cardLengthFor(10)).toBe("2 câu, câu đầu là ý chính");
  });
});

describe("output schema unchanged by v5 (FakeProvider and UI need no change)", () => {
  const cards: PromptCard[] = [
    { nameEn: "The Star", nameVi: "Ngôi Sao", position: "past", positionLabel: "Quá khứ", orientation: "upright", keywords: ["hy vọng"], meaning: "Hồi phục niềm tin." },
    { nameEn: "Five of Cups", nameVi: "Năm Cốc", position: "present", positionLabel: "Hiện tại", orientation: "reversed", keywords: ["buông bỏ"], meaning: "Bắt đầu chấp nhận mất mát." },
    { nameEn: "The Sun", nameVi: "Mặt Trời", position: "future", positionLabel: "Tương lai", orientation: "upright", keywords: ["niềm vui"], meaning: "Rõ ràng và ấm áp." },
  ];

  it("uses the same strict schema and FakeProvider auto output still validates", async () => {
    const ctx = buildInterpretationContext({
      question: "Công việc sắp tới thế nào?",
      topic: "career",
      spreadType: "three_cards",
      cards,
      history: [],
      maxInputTokens: 4500,
      redactHistory: (s) => s,
    });
    expect(ctx.promptVersion).toBe("interpretation-v5");
    expect(ctx.schemaName).toBe(INTERPRETATION_SCHEMA_NAME);
    expect(ctx.jsonSchema).toBe(INTERPRETATION_JSON_SCHEMA);
    expect((INTERPRETATION_JSON_SCHEMA as { required: string[] }).required).toEqual([
      "summary", "cards_analysis", "overall_interpretation", "positive_aspects", "challenges", "advice", "reflection_questions",
    ]);
    expect(ctx.input).toContain("Độ dài phân tích mỗi lá: 3 câu, câu đầu là ý chính");

    const out = await FakeProvider.auto().interpret({
      instructions: ctx.instructions,
      input: ctx.input,
      schemaName: ctx.schemaName,
      jsonSchema: ctx.jsonSchema,
      maxOutputTokens: 2500,
      timeoutMs: 55_000,
    });
    const parsed = validateInterpretation(out.text, cards);
    expect(parsed.cards_analysis.map((c) => c.card_name)).toEqual(["The Star", "Five of Cups", "The Sun"]);
  });
});
