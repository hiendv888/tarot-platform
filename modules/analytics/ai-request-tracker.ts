// Implements: FR-ANA-001, FR-READ-016
// Một dòng `ai_requests` cho MỖI attempt gọi LLM (thành công hoặc lỗi): actor, loại lời gọi, idempotency key,
// prompt_version, model đã yêu cầu, token, latency, trạng thái, mã lỗi. Không bao giờ lưu prompt hay câu
// trả lời (R5). Bảng này vừa là audit trail chi phí (R12) vừa là nguồn đếm quota ngày (FR-READ-016).
import type { PrismaClient } from "@/generated/prisma/client";
import { AppError } from "@/lib/http/errors";
import { isProviderError, type ProviderUsage } from "@/modules/ai/provider";

export type AiRequestKind = "initial_interpretation" | "follow_up";

export type AiAttemptRecord = {
  /** Luôn là user của session (R9). */
  userId: string;
  readingId: string;
  requestType: AiRequestKind;
  idempotencyKey?: string | null;
  attempt: number;
  promptVersion: string;
  /** Model đã yêu cầu theo loại lời gọi (`provider.modelFor(kind)`, FR-READ-018). */
  model: string;
  /** null khi provider không trả kết quả (timeout, lỗi mạng…): token = 0. */
  usage: ProviderUsage | null;
  latencyMs: number;
  status: "SUCCEEDED" | "FAILED";
  errorCode?: string | null;
};

const nonNegativeInt = (n: number) => (Number.isFinite(n) && n > 0 ? Math.round(n) : 0);

export async function recordAiAttempt(db: PrismaClient, rec: AiAttemptRecord): Promise<void> {
  await db.aiRequest.create({
    data: {
      userId: rec.userId,
      readingId: rec.readingId,
      requestType: rec.requestType,
      idempotencyKey: rec.idempotencyKey ?? null,
      attempt: rec.attempt,
      promptVersion: rec.promptVersion,
      model: rec.model,
      inputTokens: nonNegativeInt(rec.usage?.input ?? 0),
      outputTokens: nonNegativeInt(rec.usage?.output ?? 0),
      cachedTokens: nonNegativeInt(rec.usage?.cached ?? 0),
      latencyMs: nonNegativeInt(rec.latencyMs),
      status: rec.status,
      errorCode: rec.status === "FAILED" ? (rec.errorCode ?? "AI_UNAVAILABLE") : null,
    },
  });
}

/** Mã lỗi của một attempt thất bại: mã ProviderError (AI_TIMEOUT, AI_RATE_LIMITED…) hoặc INVALID_OUTPUT. */
export function attemptErrorCode(error: unknown): string {
  if (isProviderError(error)) return error.code;
  if (error instanceof AppError) return error.code;
  return "AI_UNAVAILABLE";
}
