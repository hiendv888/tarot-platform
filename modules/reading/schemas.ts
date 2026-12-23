// Implements: FR-DRAW-003, FR-DRAW-005
// Schema request tạo reading. Chỉ có question/topic/spread_type: mọi trường lá bài (`cards`, `card_ids`,
// `orientation`), seed hay `user_id` client gửi đều bị Zod strip — lá do server rút (R1), user lấy từ
// session (R9).
import { z } from "zod";
import { SPREAD_TYPES, type SpreadType } from "./spread-config";

export const TOPICS = ["love", "career", "finance", "family", "general"] as const;
export type Topic = (typeof TOPICS)[number];

export const QUESTION_MIN = 3;
export const QUESTION_MAX = 500;

export const createReadingSchema = z
  .object({
    question: z.string().trim().min(QUESTION_MIN).max(QUESTION_MAX),
    topic: z.enum(TOPICS),
    spread_type: z.enum(SPREAD_TYPES as [SpreadType, ...SpreadType[]]),
  })
  .strip();

export type CreateReadingBody = z.infer<typeof createReadingSchema>;
