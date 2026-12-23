// Implements: FR-READ-016, FR-READ-022, FR-SEC-001, FR-ANA-001
// Trần chi phí AI do server quyết (DESIGN §5, R6). Hai trần tính trên `ai_requests` từ 00:00 giờ Việt Nam
// (UTC+7, không DST), mỗi attempt một dòng nên retry cũng tốn lượt. Đơn vị là lượt quota, không phải số dòng:
// mỗi dòng chiếm `quota_units` lượt — attempt luận giải spread 7–10 lá = 2, còn lại 1 (`quotaUnitsFor`) — để trần
// đã duyệt theo chi phí của spread nhanh không bị nhân đôi khi mọi request chọn Thập tự Celtic.
//   - quota user: tổng lượt hôm nay của user chạm AI_MAX_REQUESTS_PER_USER ⇒ 429 AI_QUOTA_EXCEEDED;
//   - trần toàn hệ thống: tổng lượt hôm nay (mọi user, kể cả dòng đã gỡ user) chạm AI_MAX_REQUESTS_PER_DAY
//     ⇒ 503 AI_DAILY_CAP_REACHED.
// Hai bước:
//   1. `guardAiCost` (trước claim/ghi message): kiểm tra chỉ đọc (đã dùng ≥ trần) rồi limiter 20/10 phút/user +
//      60/10 phút/IP. Chặn sớm không tốn lượt limiter, không đụng reading.
//   2. `reserveAiAttempt` (ngay trước MỖI lời gọi provider): ghi dòng STARTED mang `quota_units` của attempt trước,
//      rồi cộng `quota_units` mọi dòng đã commit của hôm nay (gồm dòng của mình); tổng > trần ⇒ xoá đúng dòng vừa
//      ghi và từ chối. Mỗi request chỉ cộng sau khi dòng của chính nó đã commit, nên request cộng sau cùng trong số
//      các request được đi tiếp luôn thấy dòng (đủ trọng số) của tất cả số còn lại; tổng nó thấy ≤ trần ⇒ tổng lượt
//      của mọi request được đi tiếp không bao giờ vượt trần dù chạy đồng thời. Khi tranh chấp sát trần có thể từ
//      chối thừa (fail closed); request bị từ chối không để lại dòng nào.
import type { PrismaClient } from "@/generated/prisma/client";
import { AppError } from "@/lib/http/errors";
import { log } from "@/lib/log";
import { discardAiAttempt, startAiAttempt, type AiAttemptStart } from "@/modules/analytics/ai-request-tracker";
import { limitRule } from "@/modules/security/limits";
import { enforce } from "@/modules/security/rate-limiter";

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Trần lượt quota AI mỗi ngày (giờ VN): theo user và toàn hệ thống. */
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

/** Tổng lượt quota hôm nay: của user và toàn hệ thống. */
type DailyUnits = { user: number; total: number };

async function unitsToday(db: PrismaClient, userId: string, now: Date): Promise<DailyUnits> {
  const since = startOfVietnamDay(now);
  const [user, total] = await Promise.all([
    db.aiRequest.aggregate({ _sum: { quotaUnits: true }, where: { userId, createdAt: { gte: since } } }),
    db.aiRequest.aggregate({ _sum: { quotaUnits: true }, where: { createdAt: { gte: since } } }),
  ]);
  return { user: user._sum.quotaUnits ?? 0, total: total._sum.quotaUnits ?? 0 };
}

/**
 * Lỗi nếu request không còn đủ lượt; null nếu còn. `ownUnits` là lượt của dòng giữ chỗ của chính request đã nằm
 * trong tổng (0 ở bước chỉ đọc). Phần đã dùng (không tính dòng của mình) + lượt request cần (bước chỉ đọc chưa biết
 * trọng số: tối thiểu 1) vượt trần ⇒ từ chối — tức bước chỉ đọc chặn khi đã dùng ≥ trần, bước giữ chỗ chặn khi tổng
 * gồm dòng của mình > trần. Quota user xét trước: user tự hết lượt nhận 429 kể cả khi hệ thống cũng hết trần.
 */
function budgetRefusal(units: DailyUnits, limits: AiLimits, now: Date, ownUnits: number): AppError | null {
  const retryAfterSec = secondsUntilNextVietnamDay(now);
  const requested = Math.max(ownUnits, 1);
  if (units.user - ownUnits + requested > limits.maxPerUser) return new AppError("AI_QUOTA_EXCEEDED", { retryAfterSec });
  const used = units.total - ownUnits;
  if (used + requested > limits.maxPerDay) {
    // Chỉ số lượt — không id, không nội dung (R5).
    log.warn("ai.daily_cap_reached", { count: used });
    return new AppError("AI_DAILY_CAP_REACHED", { retryAfterSec });
  }
  return null;
}

/** Kiểm tra chỉ đọc: ném 429 AI_QUOTA_EXCEEDED / 503 AI_DAILY_CAP_REACHED khi đã dùng hết lượt hôm nay. */
export async function assertAiBudget(db: PrismaClient, userId: string, limits: AiLimits, now: Date): Promise<void> {
  const refusal = budgetRefusal(await unitsToday(db, userId, now), limits, now, 0);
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
 * Giữ chỗ nguyên tử cho MỘT attempt: ghi dòng `ai_requests` STARTED mang `quota_units` của attempt (mặc định 1),
 * cộng lại lượt hôm nay tính cả dòng đó; vượt trần ⇒ xoá dòng vừa ghi và ném lỗi trần (không gọi LLM). Trả id dòng
 * để cập nhật kết quả theo id.
 */
export async function reserveAiAttempt(db: PrismaClient, rec: AiAttemptStart, limits: AiLimits, now: Date): Promise<string> {
  const ownUnits = rec.quotaUnits ?? 1;
  const id = await startAiAttempt(db, { ...rec, quotaUnits: ownUnits });
  let refusal: AppError | null;
  try {
    refusal = budgetRefusal(await unitsToday(db, rec.userId, now), limits, now, ownUnits);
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
