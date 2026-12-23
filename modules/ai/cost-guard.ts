// Implements: FR-READ-016, FR-SEC-001, FR-ANA-001
// Trần chi phí AI do server quyết (DESIGN §5, R6). Hai trần đếm trên `ai_requests` từ 00:00 giờ Việt Nam
// (UTC+7, không DST), mỗi attempt một dòng nên retry cũng tốn lượt:
//   - quota user: ≥ AI_MAX_REQUESTS_PER_USER ⇒ 429 AI_QUOTA_EXCEEDED;
//   - trần toàn hệ thống: ≥ AI_MAX_REQUESTS_PER_DAY (mọi user, kể cả dòng đã gỡ user) ⇒ 503 AI_DAILY_CAP_REACHED.
// Hai bước:
//   1. `guardAiCost` (trước claim/ghi message): kiểm tra chỉ đọc rồi limiter 20/10 phút/user + 60/10 phút/IP.
//      Chặn sớm không tốn lượt limiter, không đụng reading.
//   2. `reserveAiAttempt` (ngay trước MỖI lời gọi provider): ghi dòng STARTED trước, rồi đếm mọi dòng đã commit
//      của hôm nay; vượt trần ⇒ xoá đúng dòng vừa ghi và từ chối. Mỗi request chỉ đếm sau khi dòng của chính
//      nó đã commit, nên request đếm sau cùng trong số các request được đi tiếp luôn thấy dòng của tất cả số
//      còn lại ⇒ tổng không bao giờ vượt trần dù chạy đồng thời. Khi tranh chấp sát trần có thể từ chối thừa
//      (fail closed); request bị từ chối không để lại dòng nào.
import type { PrismaClient } from "@/generated/prisma/client";
import { AppError } from "@/lib/http/errors";
import { log } from "@/lib/log";
import { discardAiAttempt, startAiAttempt, type AiAttemptStart } from "@/modules/analytics/ai-request-tracker";
import { limitRule } from "@/modules/security/limits";
import { enforce } from "@/modules/security/rate-limiter";

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Trần lời gọi AI mỗi ngày (giờ VN): theo user và toàn hệ thống. */
export type AiLimits = { maxPerUser: number; maxPerDay: number };

/** Trần ngày từ cấu hình AI (`AI_MAX_REQUESTS_PER_USER`, `AI_MAX_REQUESTS_PER_DAY`). */
export function aiLimits(ai: { maxRequestsPerUser: number; maxRequestsPerDay: number }): AiLimits {
  return { maxPerUser: ai.maxRequestsPerUser, maxPerDay: ai.maxRequestsPerDay };
}

/** Thời điểm 00:00 giờ Việt Nam của ngày chứa `now`, dưới dạng Date (UTC). */
export function startOfVietnamDay(now: Date): Date {
  const local = now.getTime() + VN_OFFSET_MS;
  return new Date(Math.floor(local / DAY_MS) * DAY_MS - VN_OFFSET_MS);
}

/** Số giây tới 00:00 giờ Việt Nam kế tiếp — giá trị Retry-After khi hết quota/trần ngày. */
export function secondsUntilNextVietnamDay(now: Date): number {
  const next = startOfVietnamDay(now).getTime() + DAY_MS;
  return Math.ceil((next - now.getTime()) / 1000);
}

/** Lỗi từ chối vì trần ngày (quota user hoặc trần toàn hệ thống) — không có lời gọi LLM nào được thực hiện. */
export function isAiBudgetError(error: unknown): error is AppError {
  return error instanceof AppError && (error.code === "AI_QUOTA_EXCEEDED" || error.code === "AI_DAILY_CAP_REACHED");
}

type DailyCounts = { user: number; total: number };

async function countToday(db: PrismaClient, userId: string, now: Date): Promise<DailyCounts> {
  const since = startOfVietnamDay(now);
  const [user, total] = await Promise.all([
    db.aiRequest.count({ where: { userId, createdAt: { gte: since } } }),
    db.aiRequest.count({ where: { createdAt: { gte: since } } }),
  ]);
  return { user, total };
}

/**
 * Lỗi nếu phần đã dùng (không tính dòng giữ chỗ của chính request, `ownRow`) chạm trần; null nếu còn lượt.
 * Quota user xét trước: user tự hết lượt nhận 429 kể cả khi hệ thống cũng hết trần.
 */
function budgetRefusal(counts: DailyCounts, limits: AiLimits, now: Date, ownRow: 0 | 1): AppError | null {
  const retryAfterSec = secondsUntilNextVietnamDay(now);
  if (counts.user - ownRow >= limits.maxPerUser) return new AppError("AI_QUOTA_EXCEEDED", { retryAfterSec });
  const used = counts.total - ownRow;
  if (used >= limits.maxPerDay) {
    // Chỉ số đếm — không id, không nội dung (R5).
    log.warn("ai.daily_cap_reached", { count: used });
    return new AppError("AI_DAILY_CAP_REACHED", { retryAfterSec });
  }
  return null;
}

/** Kiểm tra chỉ đọc: ném 429 AI_QUOTA_EXCEEDED / 503 AI_DAILY_CAP_REACHED khi đã chạm trần hôm nay. */
export async function assertAiBudget(db: PrismaClient, userId: string, limits: AiLimits, now: Date): Promise<void> {
  const refusal = budgetRefusal(await countToday(db, userId, now), limits, now, 0);
  if (refusal) throw refusal;
}

/** Limiter AI theo user (từ session) và theo IP; vượt ngưỡng ⇒ 429 RATE_LIMITED kèm Retry-After. */
export async function enforceAiRateLimit(db: PrismaClient, userId: string, ip: string, now: Date): Promise<void> {
  await enforce(db, { ...limitRule("ai_user", userId), now });
  await enforce(db, { ...limitRule("ai_ip", ip), now });
}

/** Trần ngày (chỉ đọc) rồi limiter — gọi trước bước đầu tiên có thể dẫn tới lời gọi LLM. */
export async function guardAiCost(
  db: PrismaClient,
  args: { userId: string; ip: string; limits: AiLimits; now: Date },
): Promise<void> {
  await assertAiBudget(db, args.userId, args.limits, args.now);
  await enforceAiRateLimit(db, args.userId, args.ip, args.now);
}

/** Xoá dòng giữ chỗ không dùng; lỗi chỉ được log (dòng còn STARTED vẫn tính quota — fail closed). */
async function releaseReservation(db: PrismaClient, id: string, attempt: number): Promise<void> {
  try {
    await discardAiAttempt(db, id);
  } catch (error) {
    log.error("ai.request_discard_failed", {
      aiRequestId: id,
      attempt,
      errorName: error instanceof Error ? error.name : typeof error,
    });
  }
}

/**
 * Giữ chỗ nguyên tử cho MỘT attempt: ghi dòng `ai_requests` STARTED, đếm lại trần ngày tính cả dòng đó;
 * vượt ⇒ xoá dòng vừa ghi và ném lỗi trần (không gọi LLM). Trả id dòng để cập nhật kết quả theo id.
 */
export async function reserveAiAttempt(db: PrismaClient, rec: AiAttemptStart, limits: AiLimits, now: Date): Promise<string> {
  const id = await startAiAttempt(db, rec);
  let refusal: AppError | null;
  try {
    refusal = budgetRefusal(await countToday(db, rec.userId, now), limits, now, 1);
  } catch (error) {
    await releaseReservation(db, id, rec.attempt);
    throw error;
  }
  if (refusal) {
    await releaseReservation(db, id, rec.attempt);
    throw refusal;
  }
  return id;
}
