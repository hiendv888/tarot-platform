// Implements: FR-READ-001, FR-READ-013, FR-READ-015, FR-SEC-005, FR-SEC-009
// Body của POST /readings/{id}/interpret và /follow-up. Mọi trường lá bài, user_id hay prompt client gửi đều
// bị strip — lá do server rút (R1), user lấy từ session (R9).
import { z } from "zod";

export const IDEMPOTENCY_KEY_MAX = 100;

/**
 * Key được lưu vào `ai_requests`/`conversation_messages`: chỉ chữ/số ASCII và `:` `_` `-` (UUID,
 * `interpret:{readingId}:{n}`), để client không lưu được văn bản tự do (câu hỏi, PII) qua trường này (R5).
 */
export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9:_-]+$/;

const idempotencyKey = (min: number) =>
  z.string().trim().min(min).max(IDEMPOTENCY_KEY_MAX).regex(IDEMPOTENCY_KEY_PATTERN);

export const interpretBodySchema = z
  .object({
    idempotency_key: idempotencyKey(1).optional(),
  })
  .strip();

export type InterpretBody = z.infer<typeof interpretBodySchema>;

export const FOLLOW_UP_QUESTION_MAX = 500;
export const FOLLOW_UP_KEY_MIN = 8;

/**
 * Follow-up: câu hỏi trim 1..500; idempotency_key bắt buộc 8..100 ký tự `[A-Za-z0-9:_-]` — khoá chống gọi
 * LLM trùng (FR-READ-015).
 */
export const followUpBodySchema = z
  .object({
    question: z.string().trim().min(1).max(FOLLOW_UP_QUESTION_MAX),
    idempotency_key: idempotencyKey(FOLLOW_UP_KEY_MIN),
  })
  .strip();

export type FollowUpBody = z.infer<typeof followUpBodySchema>;
