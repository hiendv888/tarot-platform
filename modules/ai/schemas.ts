// Implements: FR-READ-001, FR-SEC-009
// Body của POST /readings/{id}/interpret. Chỉ có idempotency_key (ghi vào ai_requests); mọi trường lá bài,
// user_id hay prompt client gửi đều bị strip — lá do server rút (R1), user lấy từ session (R9).
import { z } from "zod";

export const IDEMPOTENCY_KEY_MAX = 100;

export const interpretBodySchema = z
  .object({
    idempotency_key: z.string().trim().min(1).max(IDEMPOTENCY_KEY_MAX).optional(),
  })
  .strip();

export type InterpretBody = z.infer<typeof interpretBodySchema>;
