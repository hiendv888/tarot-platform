// Implements: FR-ANA-001, FR-READ-016
// Một dòng `ai_requests` cho MỖI attempt gọi LLM: actor, loại lời gọi, idempotency key, prompt_version, model
// đã yêu cầu, token, latency, trạng thái, mã lỗi. Không bao giờ lưu prompt hay câu trả lời (R5). Bảng này vừa
// là audit trail chi phí (R12) vừa là nguồn đếm quota ngày (FR-READ-016): quota tính tổng `quota_units` — attempt
// luận giải spread 7–10 lá chiếm 2 lượt, còn lại 1.
// Vòng đời: dòng được ghi TRƯỚC lời gọi với status STARTED (giữ chỗ quota, cost-guard), rồi cập nhật THEO ID
// thành SUCCEEDED/FAILED khi attempt kết thúc. Reading/user bị xoá giữa chừng chỉ gỡ liên kết (FK SET NULL) nên
// lời gọi đã tốn token luôn còn dòng; cập nhật theo id không phụ thuộc reading/user còn tồn tại.
import type { PrismaClient } from "@/generated/prisma/client";
import { AppError } from "@/lib/http/errors";
import { log } from "@/lib/log";
import { isProviderError, type ProviderUsage } from "@/modules/ai/provider";

export type AiRequestKind = "initial_interpretation" | "follow_up";

/** Phần biết trước lời gọi — ghi khi giữ chỗ (status STARTED, token 0, latency 0). */
export type AiAttemptStart = {
  /** Luôn là user của session (R9). */
  userId: string;
  readingId: string;
  requestType: AiRequestKind;
  idempotencyKey?: string | null;
  attempt: number;
  promptVersion: string;
  /** Model đã yêu cầu theo loại lời gọi (`provider.modelFor(kind)`, FR-READ-018). */
  model: string;
  /** Lượt quota attempt này chiếm (`quotaUnitsFor`, FR-READ-016); mặc định 1 (spread 1–6 lá, follow-up). */
  quotaUnits?: number;
};

/** Kết quả của attempt — ghi đè lên đúng dòng STARTED theo id. */
export type AiAttemptResult = {
  /** null khi provider không trả kết quả (timeout, lỗi mạng…): token = 0. */
  usage: ProviderUsage | null;
  latencyMs: number;
  status: "SUCCEEDED" | "FAILED";
  errorCode?: string | null;
};

const nonNegativeInt = (n: number) => (Number.isFinite(n) && n > 0 ? Math.round(n) : 0);

/** Ghi dòng STARTED cho một attempt sắp gọi LLM; trả id của dòng. */
export async function startAiAttempt(db: PrismaClient, rec: AiAttemptStart): Promise<string> {
  const row = await db.aiRequest.create({
    data: {
      userId: rec.userId,
      readingId: rec.readingId,
      requestType: rec.requestType,
      idempotencyKey: rec.idempotencyKey ?? null,
      attempt: rec.attempt,
      promptVersion: rec.promptVersion,
      model: rec.model,
      quotaUnits: rec.quotaUnits ?? 1,
      status: "STARTED",
    },
    select: { id: true },
  });
  return row.id;
}

/** Bỏ dòng STARTED của attempt không được gọi (vượt quota/trần) — chỉ xoá đúng dòng đó khi còn STARTED. */
export async function discardAiAttempt(db: PrismaClient, id: string): Promise<void> {
  await db.aiRequest.deleteMany({ where: { id, status: "STARTED" } });
}

/**
 * Ghi kết quả attempt lên dòng STARTED theo id. Không bao giờ ném: lỗi DB ở bước này chỉ được log
 * (`ai.request_update_failed`, chỉ id) — dòng giữ STARTED, vẫn tính quota và hiện là "chưa kết thúc" trên /admin.
 */
export async function finishAiAttempt(db: PrismaClient, id: string, attempt: number, res: AiAttemptResult): Promise<void> {
  try {
    await db.aiRequest.updateMany({
      where: { id },
      data: {
        inputTokens: nonNegativeInt(res.usage?.input ?? 0),
        outputTokens: nonNegativeInt(res.usage?.output ?? 0),
        cachedTokens: nonNegativeInt(res.usage?.cached ?? 0),
        latencyMs: nonNegativeInt(res.latencyMs),
        status: res.status,
        errorCode: res.status === "FAILED" ? (res.errorCode ?? "AI_UNAVAILABLE") : null,
      },
    });
  } catch (error) {
    log.error("ai.request_update_failed", {
      aiRequestId: id,
      attempt,
      errorName: error instanceof Error ? error.name : typeof error,
    });
  }
}

/** Mã lỗi của một attempt thất bại: mã ProviderError (AI_TIMEOUT, AI_RATE_LIMITED…) hoặc INVALID_OUTPUT. */
export function attemptErrorCode(error: unknown): string {
  if (isProviderError(error)) return error.code;
  if (error instanceof AppError) return error.code;
  return "AI_UNAVAILABLE";
}
