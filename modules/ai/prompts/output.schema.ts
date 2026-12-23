// Implements: FR-READ-008, FR-READ-012, FR-READ-013, FR-READ-021
// Schema output: Zod để kiểm ở server, JSON Schema strict cho OpenAI Structured Outputs (mọi field required,
// additionalProperties false). Hai bản phải khớp nhau — unit test đối chiếu danh sách field.
// v3 (FR-READ-021): không còn `disclaimer` — UI luôn hiển thị câu tham khảo cố định (FR-READ-012). Interpretation v2
// đã lưu (có disclaimer) vẫn được đọc ở client và follow-up; schema này chỉ kiểm output mới của LLM.
import { z } from "zod";

const text = z.string().trim().min(1);

export const InterpretationSchema = z
  .object({
    summary: text,
    cards_analysis: z
      .array(
        z
          .object({
            card_name: text,
            position: text,
            orientation: z.enum(["upright", "reversed"]),
            interpretation: text,
          })
          .strict(),
      )
      .min(1),
    overall_interpretation: text,
    positive_aspects: z.array(text),
    challenges: z.array(text),
    advice: text,
    reflection_questions: z.array(text),
  })
  .strict();

export type Interpretation = z.infer<typeof InterpretationSchema>;

export const FollowUpSchema = z.object({ answer: text }).strict();

export type FollowUpAnswer = z.infer<typeof FollowUpSchema>;

export const INTERPRETATION_SCHEMA_NAME = "tarot_interpretation";
export const FOLLOW_UP_SCHEMA_NAME = "tarot_follow_up";

const str = { type: "string" } as const;
const strArray = { type: "array", items: str } as const;

export const INTERPRETATION_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: [
    "summary",
    "cards_analysis",
    "overall_interpretation",
    "positive_aspects",
    "challenges",
    "advice",
    "reflection_questions",
  ],
  properties: {
    summary: str,
    cards_analysis: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["card_name", "position", "orientation", "interpretation"],
        properties: {
          card_name: str,
          position: str,
          orientation: { type: "string", enum: ["upright", "reversed"] },
          interpretation: str,
        },
      },
    },
    overall_interpretation: str,
    positive_aspects: strArray,
    challenges: strArray,
    advice: str,
    reflection_questions: strArray,
  },
};

export const FOLLOW_UP_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["answer"],
  properties: { answer: str },
};
