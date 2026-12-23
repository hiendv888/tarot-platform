// Implements: FR-READ-002, FR-READ-013, FR-READ-014, FR-READ-015, FR-READ-016, FR-READ-018, FR-READ-020, FR-ANA-001
// Hỏi tiếp trong phạm vi MỘT reading đã COMPLETED (DESIGN §3b, §5): không đổi lá, không tạo reading,
// không gọi LLM trùng cho cùng idempotency key.
//   owner load → COMPLETED? (409) → safety câu hỏi mới + câu hỏi gốc + bối cảnh gốc (crisis → 422, không ghi gì) → key đã có câu trả
//   lời → trả lại (0 lời gọi) / message user của key còn mới (< 120 s) → 202 / quá hạn → xoá, xử lý lại →
//   ≥ 5 follow-up thành công → 409 → AI đã cấu hình? (503) → quota user / trần ngày toàn hệ thống (429/503,
//   chỉ đọc) + limiter (429) → context (câu hỏi gốc, bối cảnh gốc, lá không ý nghĩa, summary + overall, ≤ 5
//   message của reading; trần output/timeout của follow-up, không dùng trần của luận giải) → insert message user (unique (reading_id, idempotency_key, role) là khoá) → withRetry(giữ chỗ
//   ai_requests STARTED + provider.followUp + validate), mỗi attempt một dòng cập nhật theo id → insert message
//   assistant cùng key → 200. Lỗi cuối (kể cả bị từ chối giữ chỗ: 429/503) → xoá message user → 504/502.
import type { PrismaClient } from "@/generated/prisma/client";
import { AppError } from "@/lib/http/errors";
import { log } from "@/lib/log";
import { attemptErrorCode } from "@/modules/analytics/ai-request-tracker";
import {
  countAnsweredFollowUps,
  findReadingForAi,
  messagesForKey,
  recentReadingMessages,
  type KeyedMessage,
} from "./ai-repository";
import { aiLimits, guardAiCost } from "./cost-guard";
import { followUpPromptContext } from "./follow-up-context";
import type { InterpretDeps } from "./interpretation-service";
import { validateFollowUp } from "./output-validator";
import { AiNotConfiguredError } from "./provider-factory";
import { classifyQuestion, classifyReadingInput } from "./safety";
import { SUPPORT_RESOURCES } from "./support-resources";
import type { FollowUpAnswer } from "./prompts/output.schema";
import { callTracked, PersistFailedError, toClientError, type TrackedOutcome } from "./tracked-call";

/** Số follow-up thành công tối đa cho một reading (FR-READ-016). */
export const MAX_FOLLOW_UPS = 5;
/** Message user chưa có câu trả lời quá hạn này được coi như bị bỏ dở và chiếm lại được (DESIGN §3b). */
export const FOLLOW_UP_CLAIM_TTL_MS = 120_000;

export type FollowUpDeps = InterpretDeps;

export type FollowUpArgs = {
  readingId: string;
  /** Luôn là id lấy từ session ở server (R9). */
  userId: string;
  ip: string;
  /** Đã trim, 1..500 ký tự (schema request). */
  question: string;
  idempotencyKey: string;
  now?: Date;
};

export type FollowUpMessageDto = { id: string; role: "assistant"; content: string; created_at: string };
export type FollowUpUsage = { input_tokens: number; output_tokens: number };

export type FollowUpResponse =
  | { reading_id: string; message: FollowUpMessageDto; usage: FollowUpUsage }
  | { reading_id: string; status: "processing" };

const ZERO_USAGE: FollowUpUsage = { input_tokens: 0, output_tokens: 0 };

const SELECT_MESSAGE = { id: true, role: true, content: true, createdAt: true } as const;

function answered(readingId: string, row: KeyedMessage, usage: FollowUpUsage): FollowUpResponse {
  return {
    reading_id: readingId,
    message: { id: row.id, role: "assistant", content: row.content, created_at: row.createdAt.toISOString() },
    usage,
  };
}

const isFresh = (row: KeyedMessage, now: Date) => row.createdAt.getTime() >= now.getTime() - FOLLOW_UP_CLAIM_TTL_MS;

/** Trùng key: có câu trả lời → trả lại (FR-READ-015); message user còn mới → 202; null = không có gì đang giữ key. */
function replayOf(readingId: string, existing: { user?: KeyedMessage; assistant?: KeyedMessage }, now: Date): FollowUpResponse | null {
  if (existing.assistant) return answered(readingId, existing.assistant, ZERO_USAGE);
  if (existing.user && isFresh(existing.user, now)) return { reading_id: readingId, status: "processing" };
  return null;
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

/** Nhả khoá: xoá đúng message user của request này (theo id), không đụng message của request khác. */
async function releaseUserMessage(db: PrismaClient, row: KeyedMessage, userId: string, readingId: string): Promise<void> {
  try {
    await db.conversationMessage.deleteMany({ where: { id: row.id, userId, role: "user" } });
  } catch (error) {
    // Message user mồ côi tự hết hạn sau 120 s (lần gửi lại cùng key sẽ chiếm lại); lỗi gốc vẫn được trả.
    log.error("follow_up.release_failed", { readingId, userId, errorName: error instanceof Error ? error.name : typeof error });
  }
}

export async function askFollowUp(deps: FollowUpDeps, args: FollowUpArgs): Promise<FollowUpResponse> {
  const { db } = deps;
  const { userId, ip, question, idempotencyKey } = args;
  const now = args.now ?? new Date();

  const reading = await findReadingForAi(db, args.readingId, userId);
  if (!reading) throw new AppError("NOT_FOUND");
  if (reading.status !== "COMPLETED") throw new AppError("READING_NOT_COMPLETED");

  // R4: câu hỏi tiếp cũng qua bộ phân loại tất định trước mọi lời gọi LLM; không ghi message nào. Câu hỏi gốc và
  // bối cảnh gốc (cả chuỗi ghép) được kiểm lại vì bộ từ khoá có thể đổi sau khi reading đã COMPLETED (DESIGN §10).
  if (
    classifyQuestion(question).label === "crisis" ||
    classifyReadingInput(reading.question, reading.context).label === "crisis"
  ) {
    // Không id: sự kiện crisis không được nối ngược về reading/user (R5).
    log.warn("follow_up.crisis_blocked", { route: "readings.follow_up" });
    throw new AppError("CRISIS_DETECTED", { resources: SUPPORT_RESOURCES });
  }

  const existing = await messagesForKey(db, reading.id, userId, idempotencyKey);
  const replay = replayOf(reading.id, existing, now);
  if (replay) return replay;
  if (existing.user) await releaseUserMessage(db, existing.user, userId, reading.id); // quá hạn, chưa có câu trả lời

  if ((await countAnsweredFollowUps(db, reading.id, userId)) >= MAX_FOLLOW_UPS) {
    throw new AppError("FOLLOW_UP_LIMIT_REACHED");
  }

  const ai = deps.ai;
  if (!ai.enabled) throw new AiNotConfiguredError(ai.reason);
  const provider = deps.provider();
  const model = provider.modelFor("follow_up");

  await guardAiCost(db, { userId, ip, limits: aiLimits(ai), now });

  // Context dựng trước khi ghi: lỗi ngân sách token / dữ liệu lá không để lại message nào.
  const context = followUpPromptContext({
    readingId: reading.id,
    originalQuestion: reading.question,
    originalContext: reading.context,
    cards: reading.cards,
    interpretation: reading.interpretation,
    messages: await recentReadingMessages(db, reading.id, userId),
    question,
    maxInputTokens: ai.maxInputTokens,
  });

  let userMessage: KeyedMessage;
  try {
    userMessage = await db.conversationMessage.create({
      data: { userId, readingId: reading.id, role: "user", content: question, idempotencyKey },
      select: SELECT_MESSAGE,
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // Request khác cùng key vừa chiếm khoá: không gọi LLM lần hai.
    const again = await messagesForKey(db, reading.id, userId, idempotencyKey);
    return replayOf(reading.id, again, now) ?? { reading_id: reading.id, status: "processing" };
  }

  let outcome: TrackedOutcome<FollowUpAnswer>;
  try {
    outcome = await callTracked(
      db,
      {
        userId,
        readingId: reading.id,
        requestType: "follow_up",
        idempotencyKey,
        promptVersion: context.promptVersion,
        model,
      },
      { limits: aiLimits(ai), now },
      () =>
        provider.followUp({
          instructions: context.instructions,
          input: context.input,
          schemaName: context.schemaName,
          jsonSchema: context.jsonSchema,
          maxOutputTokens: ai.maxOutputTokens,
          timeoutMs: ai.timeoutMs,
        }),
      validateFollowUp,
      { sleep: deps.sleep, random: deps.random },
    );
  } catch (error) {
    await releaseUserMessage(db, userMessage, userId, reading.id);
    throw error;
  }

  if (!outcome.ok) {
    await releaseUserMessage(db, userMessage, userId, reading.id);
    log.warn("follow_up.failed", {
      readingId: reading.id,
      userId,
      status: "failed",
      errorCode: attemptErrorCode(outcome.error),
      attempt: outcome.attempts,
      model,
      promptVersion: context.promptVersion,
    });
    throw toClientError(outcome.error);
  }

  let assistant: KeyedMessage;
  try {
    assistant = await db.conversationMessage.create({
      data: { userId, readingId: reading.id, role: "assistant", content: outcome.value.answer, idempotencyKey },
      select: SELECT_MESSAGE,
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      // Request chiếm lại key sau 120 s đã trả lời trước: trả câu trả lời đã lưu, không lưu thêm.
      const stored = (await messagesForKey(db, reading.id, userId, idempotencyKey)).assistant;
      if (stored) return answered(reading.id, stored, ZERO_USAGE);
    }
    await releaseUserMessage(db, userMessage, userId, reading.id);
    throw new PersistFailedError(error);
  }

  log.info("follow_up.answered", {
    readingId: reading.id,
    userId,
    status: "answered",
    attempt: outcome.attempts,
    latencyMs: outcome.latencyMs,
    model,
    promptVersion: context.promptVersion,
    inputTokens: outcome.usage.input,
    outputTokens: outcome.usage.output,
  });
  return answered(reading.id, assistant, { input_tokens: outcome.usage.input, output_tokens: outcome.usage.output });
}
