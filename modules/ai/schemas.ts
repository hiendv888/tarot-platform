// Implements: FR-READ-001, FR-READ-013, FR-READ-015, FR-SEC-009
// Body của POST /readings/{id}/interpret và /follow-up. Mọi trường lá bài, user_id hay prompt client gửi đều
// bị strip — lá do server rút (R1), user lấy từ session (R9).
import { z } from "zod";

export const IDEMPOTENCY_KEY_MAX = 100;

export const interpretBodySchema = z
  .object({
    idempotency_key: z.string().trim().min(1).max(IDEMPOTENCY_KEY_MAX).optional(),
  })
  .strip();

export type InterpretBody = z.infer<typeof interpretBodySchema>;

export const FOLLOW_UP_QUESTION_MAX = 500;
export const FOLLOW_UP_KEY_MIN = 8;

/** Follow-up: câu hỏi trim 1..500; idempotency_key bắt buộc 8..100 — khoá chống gọi LLM trùng (FR-READ-015). */
export const followUpBodySchema = z
  .object({
    question: z.string().trim().min(1).max(FOLLOW_UP_QUESTION_MAX),
    idempotency_key: z.string().trim().min(FOLLOW_UP_KEY_MIN).max(IDEMPOTENCY_KEY_MAX),
  })
  .strip();

export type FollowUpBody = z.infer<typeof followUpBodySchema>;
