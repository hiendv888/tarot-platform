// Implements: FR-DRAW-003, FR-DRAW-005, FR-READ-020
// Schema request tạo reading. Chỉ có question/topic/spread_type và `context` tuỳ chọn: mọi trường lá bài
// (`cards`, `card_ids`, `orientation`), seed hay `user_id` client gửi đều bị Zod strip — lá do server rút (R1),
// user lấy từ session (R9).
import { z } from "zod";
import { SPREAD_TYPES, type SpreadType } from "./spread-config";

export const TOPICS = ["love", "career", "finance", "family", "general"] as const;
export type Topic = (typeof TOPICS)[number];

export const QUESTION_MIN = 3;
export const QUESTION_MAX = 500;
export const CONTEXT_MAX = 500;

/**
 * Bối cảnh tuỳ chọn (FR-READ-020): trim, tối đa 500 ký tự sau trim. Thiếu, `null` hay chỉ có khoảng trắng đều
 * chuẩn hoá thành `null` — không lưu chuỗi rỗng.
 */
const contextSchema = z
  .string()
  .trim()
  .max(CONTEXT_MAX)
  .nullish()
  .transform((value) => (value ? value : null));

export const createReadingSchema = z
  .object({
    question: z.string().trim().min(QUESTION_MIN).max(QUESTION_MAX),
    topic: z.enum(TOPICS),
    spread_type: z.enum(SPREAD_TYPES as [SpreadType, ...SpreadType[]]),
    context: contextSchema,
  })
  .strip();

export type CreateReadingBody = z.infer<typeof createReadingSchema>;
