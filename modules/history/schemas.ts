// Implements: FR-HIST-001, FR-HIST-007, FR-ANA-003
// Query của GET /api/v1/readings và body của POST /readings/{id}/feedback. Param lạ (kể cả `user_id`) bị strip —
// chủ sở hữu chỉ lấy từ session (R9).
import { z } from "zod";
import { FEEDBACK_RATINGS } from "@/modules/reading/dto";
import { TOPICS } from "@/modules/reading/schemas";
import { decodeCursor, LIST_LIMIT_MAX } from "./reading-repository";

export const LIST_LIMIT_DEFAULT = 20;

export const listReadingsQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(LIST_LIMIT_MAX).default(LIST_LIMIT_DEFAULT),
    cursor: z
      .string()
      .max(200)
      .refine((c) => decodeCursor(c) !== null, { message: "invalid cursor" })
      .optional(),
    topic: z.enum(TOPICS).optional(),
    /** `desc` = mới nhất trước (mặc định), `asc` = cũ nhất trước (FR-HIST-007). */
    order: z.enum(["desc", "asc"]).default("desc"),
  })
  .strip();

export type ListReadingsQuery = z.infer<typeof listReadingsQuerySchema>;

/** Body của POST /readings/{id}/feedback: chỉ `rating`; prompt_version/model/user_id do server lấy từ reading (FR-ANA-003). */
export const feedbackBodySchema = z.object({ rating: z.enum(FEEDBACK_RATINGS) }).strip();

export type FeedbackBody = z.infer<typeof feedbackBodySchema>;
