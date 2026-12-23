// Implements: FR-READ-001, FR-READ-003, FR-READ-004, FR-READ-005, FR-READ-009, FR-READ-010, FR-READ-011, FR-READ-016, FR-READ-018, FR-READ-019, FR-READ-020, FR-READ-021, FR-READ-022, FR-HIST-004, FR-ANA-001
// Luận giải một reading ĐÚNG MỘT LẦN, fail closed (DESIGN §3a, §5):
//   owner load → trạng thái (COMPLETED → kết quả đã lưu; BLOCKED_SAFETY → 422; INTERPRETING mới → 202;
//   failure_count ≥ 3 → 409) → safety trên câu hỏi + bối cảnh (crisis → BLOCKED_SAFETY, 422) → AI đã cấu hình? (503) → quota user /
//   trần ngày toàn hệ thống (429/503, chỉ đọc) + limiter (429) → claim nguyên tử → grounding snapshot + history
//   → context (bối cảnh trong <user_context>, ngân sách token) → withRetry(giữ chỗ ai_requests STARTED +
//   provider.interpret + validate; trần input/output + timeout theo số lá (readingBudget); timeout mỗi attempt và quyết
//   định thử lại theo deadline của ngân sách provider nên mọi attempt vừa maxDuration của route — FR-READ-021/022),
//   mỗi attempt một dòng cập nhật theo id → MỘT transaction lưu COMPLETED +
//   interpretation + prompt_version + model + token + 2 message; lỗi cuối → FAILED, failure_count + 1, last_error_code → 504 AI_TIMEOUT / 502.
//   Attempt đầu bị từ chối giữ chỗ (request đồng thời đã dùng hết lượt) → trả reading về trạng thái trước claim
//   (không tăng failure_count) → 429/503.
// Không transaction nào mở trong lúc gọi provider. Mọi cập nhật sau claim đều khoá theo đúng claim của
// request này (status INTERPRETING + interpret_started_at), nên request bị chiếm lại sau 120 s không ghi đè.
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { INTERPRET_PROVIDER_BUDGET_MS, type AiConfig } from "@/lib/config";
import { AppError } from "@/lib/http/errors";
import { log } from "@/lib/log";
import { findReadingForAi, recentUserHistory, type AiReading } from "./ai-repository";
import { attemptDeadline, monotonicClock, type Clock } from "./attempt-deadline";
import { buildInterpretationContext, DeckContentMissingError, TokenBudgetError } from "./context-builder";
import { aiLimits, guardAiCost, isAiBudgetError } from "./cost-guard";
import { toPromptCards } from "./grounding";
import { InvalidOutputError, validateInterpretation } from "./output-validator";
import { isProviderError, type AIProvider } from "./provider";
import { AiNotConfiguredError } from "./provider-factory";
import { INTERPRETATION_PROMPT_VERSION } from "./prompts/interpretation.prompt";
import type { Interpretation } from "./prompts/output.schema";
import { quotaUnitsFor } from "./quota-units";
import { readingBudget } from "./reading-budget";
import { classifyReadingInput } from "./safety";
import { SUPPORT_RESOURCES } from "./support-resources";
import { callTracked, PersistFailedError, toClientError } from "./tracked-call";
import type { ReadingTopic, SpreadKind } from "./types";

/** Claim INTERPRETING quá hạn này được coi như FAILED và chiếm lại được (FR-READ-019). */
export const CLAIM_TTL_MS = 120_000;
/** Số lần interpret thất bại tối đa cho một reading (FR-READ-011). */
export const MAX_INTERPRET_FAILURES = 3;

export type InterpretDeps = {
  db: PrismaClient;
  /** Lazy: chỉ dựng provider sau khi qua safety, để AI_NOT_CONFIGURED trả đúng bước. */
  provider: () => AIProvider;
  ai: AiConfig;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  /** Đồng hồ đơn điệu (ms) cho deadline của ngân sách provider; inject trong test để tất định. */
  clock?: Clock;
};

export type InterpretArgs = {
  readingId: string;
  /** Luôn là id lấy từ session ở server (R9). */
  userId: string;
  ip: string;
  idempotencyKey?: string;
  now?: Date;
};

export type InterpretUsage = { input_tokens: number; output_tokens: number };

export type InterpretResponse =
  | { reading_id: string; status: "completed"; interpretation: Interpretation; usage: InterpretUsage }
  | { reading_id: string; status: "interpreting" };

type Claim = { id: string; userId: string; startedAt: Date };
type EnabledAi = Extract<AiConfig, { enabled: true }>;
type CallStats = { attempts: number };

const crisisError = () => new AppError("CRISIS_DETECTED", { resources: SUPPORT_RESOURCES });

const isFreshClaim = (startedAt: Date | null, now: Date) =>
  startedAt !== null && startedAt.getTime() >= now.getTime() - CLAIM_TTL_MS;

function storedResult(r: AiReading): InterpretResponse {
  return {
    reading_id: r.id,
    status: "completed",
    interpretation: r.interpretation as Interpretation,
    usage: { input_tokens: r.inputTokens ?? 0, output_tokens: r.outputTokens ?? 0 },
  };
}

/** Trạng thái không được gọi LLM: trả kết quả hoặc ném lỗi. `null` = reading claim được. */
function settledOutcome(r: AiReading, now: Date): InterpretResponse | null {
  if (r.status === "COMPLETED") return storedResult(r);
  if (r.status === "BLOCKED_SAFETY") throw crisisError();
  if (r.status === "INTERPRETING" && isFreshClaim(r.interpretStartedAt, now)) {
    return { reading_id: r.id, status: "interpreting" };
  }
  if (r.failureCount >= MAX_INTERPRET_FAILURES) throw new AppError("RETRY_LIMIT_REACHED");
  return null;
}

/** UPDATE … WHERE nguyên tử: chỉ một request đồng thời thắng (DESIGN §3a). */
async function claimReading(db: PrismaClient, claim: Claim): Promise<boolean> {
  const { count } = await db.reading.updateMany({
    where: {
      id: claim.id,
      userId: claim.userId,
      failureCount: { lt: MAX_INTERPRET_FAILURES },
      OR: [
        { status: { in: ["PENDING", "FAILED"] } },
        { status: "INTERPRETING", interpretStartedAt: { lt: new Date(claim.startedAt.getTime() - CLAIM_TTL_MS) } },
      ],
    },
    data: { status: "INTERPRETING", interpretStartedAt: claim.startedAt },
  });
  return count === 1;
}

const heldBy = (claim: Claim) => ({
  id: claim.id,
  userId: claim.userId,
  status: "INTERPRETING" as const,
  interpretStartedAt: claim.startedAt,
});

/**
 * Attempt đầu bị từ chối giữ chỗ (quota/trần ngày) — chưa có lời gọi LLM nào: trả reading về đúng trạng thái
 * trước claim (không tăng failure_count) để luận giải được sau. Lỗi ở bước này chỉ log; claim tự hết hạn sau 120 s.
 */
async function releaseClaim(db: PrismaClient, claim: Claim, before: AiReading): Promise<void> {
  try {
    await db.reading.updateMany({
      where: heldBy(claim),
      data: { status: before.status, interpretStartedAt: before.interpretStartedAt },
    });
  } catch (error) {
    log.error("reading.interpret_release_failed", {
      readingId: claim.id,
      userId: claim.userId,
      errorName: error instanceof Error ? error.name : typeof error,
    });
  }
}

/** Lỗi cuối → FAILED + failure_count + 1 + last_error_code, chỉ khi request này còn giữ claim. */
async function failClaim(db: PrismaClient, claim: Claim, code: string): Promise<void> {
  await db.reading.updateMany({
    where: heldBy(claim),
    data: { status: "FAILED", failureCount: { increment: 1 }, lastErrorCode: code },
  });
}

/** Mã lưu trên reading cho lỗi thuộc luồng AI; lỗi hạ tầng (DB) → PERSIST_FAILED / INTERNAL_ERROR. */
function failureCode(error: unknown): string {
  if (isProviderError(error)) return error.code;
  if (error instanceof InvalidOutputError || error instanceof DeckContentMissingError || error instanceof TokenBudgetError) {
    return error.code;
  }
  return error instanceof PersistFailedError ? "PERSIST_FAILED" : "INTERNAL_ERROR";
}

class ClaimLostError extends Error {
  constructor() {
    super("interpret claim lost");
    this.name = "ClaimLostError";
  }
}

export async function interpretReading(deps: InterpretDeps, args: InterpretArgs): Promise<InterpretResponse> {
  const { db } = deps;
  const { userId, ip } = args;
  const now = args.now ?? new Date();

  const reading = await findReadingForAi(db, args.readingId, userId);
  if (!reading) throw new AppError("NOT_FOUND");
  const early = settledOutcome(reading, now);
  if (early) return early;

  // R4: bộ phân loại tất định chạy trước mọi lời gọi LLM, kể cả khi bộ từ khoá đổi sau lúc rút bài; câu hỏi và
  // bối cảnh (FR-READ-020) được kiểm riêng từng phần và cả chuỗi ghép hai phần (DESIGN §10).
  if (classifyReadingInput(reading.question, reading.context).label === "crisis") {
    await db.reading.updateMany({
      where: { id: reading.id, userId, status: { in: ["PENDING", "FAILED", "INTERPRETING"] } },
      data: { status: "BLOCKED_SAFETY" },
    });
    // Không id: sự kiện crisis không được nối ngược về reading/user (R5).
    log.warn("reading.crisis_blocked", { route: "readings.interpret" });
    throw crisisError();
  }

  const ai = deps.ai;
  if (!ai.enabled) throw new AiNotConfiguredError(ai.reason);
  const provider = deps.provider();
  const model = provider.modelFor("interpretation");

  await guardAiCost(db, { userId, ip, limits: aiLimits(ai), now });

  const claim: Claim = { id: reading.id, userId, startedAt: now };
  if (!(await claimReading(db, claim))) return currentOutcome(db, claim, now);

  const stats: CallStats = { attempts: 0 };
  try {
    return await interpretClaimed(deps, ai, provider, reading, claim, model, args.idempotencyKey, stats);
  } catch (error) {
    if (error instanceof ClaimLostError) return currentOutcome(db, claim, now);
    if (isAiBudgetError(error)) {
      await releaseClaim(db, claim, reading);
      throw error;
    }
    const code = failureCode(error);
    try {
      await failClaim(db, claim, code);
    } catch (releaseError) {
      // Reading giữ INTERPRETING và tự mở lại sau 120 s (FR-READ-019); lỗi gốc vẫn được trả.
      log.error("reading.interpret_release_failed", {
        readingId: claim.id,
        userId,
        errorName: releaseError instanceof Error ? releaseError.name : typeof releaseError,
      });
    }
    log.warn("reading.interpret_failed", {
      readingId: claim.id,
      userId,
      status: "failed",
      errorCode: code,
      attempt: stats.attempts,
      model,
      promptVersion: INTERPRETATION_PROMPT_VERSION,
    });
    throw toClientError(error);
  }
}

/** Không thắng claim (hoặc mất claim): trả trạng thái hiện tại thay vì gọi LLM lần hai. */
async function currentOutcome(db: PrismaClient, claim: Claim, now: Date): Promise<InterpretResponse> {
  const latest = await findReadingForAi(db, claim.id, claim.userId);
  if (!latest) throw new AppError("NOT_FOUND");
  return settledOutcome(latest, now) ?? { reading_id: claim.id, status: "interpreting" };
}

async function interpretClaimed(
  deps: InterpretDeps,
  ai: EnabledAi,
  provider: AIProvider,
  reading: AiReading,
  claim: Claim,
  model: string,
  idempotencyKey: string | undefined,
  stats: CallStats,
): Promise<InterpretResponse> {
  const { db } = deps;
  const cards = toPromptCards(reading.cards);
  const history = await recentUserHistory(db, claim.userId, reading.id);
  // FR-READ-022: ngân sách theo số lá — spread chuyên sâu tới 10 lá không rơi vào TOKEN_BUDGET_EXCEEDED/AI_INCOMPLETE.
  const budget = readingBudget(
    cards.length,
    { maxInputTokens: ai.maxInputTokens, maxOutputTokens: ai.readingMaxOutputTokens, timeoutMs: ai.readingTimeoutMs },
    INTERPRET_PROVIDER_BUDGET_MS,
  );
  const context = buildInterpretationContext({
    question: reading.question,
    context: reading.context,
    topic: reading.topic as ReadingTopic,
    spreadType: reading.spreadType as SpreadKind,
    cards,
    history,
    maxInputTokens: budget.maxInputTokens,
    cardLength: budget.cardLength,
  });

  // Deadline của ngân sách provider tính từ lúc bắt đầu gọi provider: timeout mỗi attempt là phần còn lại (không quá
  // timeout của bậc), chỉ thử lại khi còn đủ thời gian — tổng chờ luôn ≤ INTERPRET_PROVIDER_BUDGET_MS (FR-READ-022).
  const deadline = attemptDeadline(budget.timeoutMs, INTERPRET_PROVIDER_BUDGET_MS, deps.clock ?? monotonicClock);
  const outcome = await callTracked(
    db,
    {
      userId: claim.userId,
      readingId: reading.id,
      requestType: "initial_interpretation",
      idempotencyKey: idempotencyKey ?? null,
      promptVersion: context.promptVersion,
      model,
      quotaUnits: quotaUnitsFor(cards.length),
    },
    { limits: aiLimits(ai), now: claim.startedAt },
    () =>
      provider.interpret({
        instructions: context.instructions,
        input: context.input,
        schemaName: context.schemaName,
        jsonSchema: context.jsonSchema,
        maxOutputTokens: budget.maxOutputTokens,
        timeoutMs: deadline.timeoutForNextAttempt(),
      }),
    (text) => validateInterpretation(text, cards),
    {
      maxAttempts: budget.maxAttempts,
      sleep: deps.sleep,
      random: deps.random,
      canRetry: (failedAttempt) => deadline.canRetryAfter(failedAttempt),
    },
  );
  stats.attempts = outcome.attempts;
  if (!outcome.ok) throw outcome.error;

  const interpretation = outcome.value;
  let saved: boolean;
  try {
    saved = await db.$transaction(async (tx) => {
      const { count } = await tx.reading.updateMany({
        where: heldBy(claim),
        data: {
          status: "COMPLETED",
          interpretation: interpretation as Prisma.InputJsonValue,
          promptVersion: context.promptVersion,
          model,
          inputTokens: outcome.usage.input,
          outputTokens: outcome.usage.output,
          cachedTokens: outcome.usage.cached,
          completedAt: new Date(),
        },
      });
      if (count !== 1) return false;
      await tx.conversationMessage.createMany({
        data: [
          { userId: claim.userId, readingId: reading.id, role: "user", content: reading.question },
          {
            userId: claim.userId,
            readingId: reading.id,
            role: "assistant",
            content: `${interpretation.summary}\n\n${interpretation.advice}`,
          },
        ],
      });
      return true;
    });
  } catch (error) {
    throw new PersistFailedError(error);
  }
  if (!saved) throw new ClaimLostError();

  log.info("reading.interpreted", {
    readingId: reading.id,
    userId: claim.userId,
    status: "completed",
    attempt: outcome.attempts,
    latencyMs: outcome.latencyMs,
    model,
    promptVersion: context.promptVersion,
    inputTokens: outcome.usage.input,
    outputTokens: outcome.usage.output,
  });
  return {
    reading_id: reading.id,
    status: "completed",
    interpretation,
    usage: { input_tokens: outcome.usage.input, output_tokens: outcome.usage.output },
  };
}
