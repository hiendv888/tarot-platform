// Implements: FR-READ-016, FR-SEC-001
// Trần chi phí AI kiểm TRƯỚC khi claim reading / ghi message (DESIGN §5, R6):
//   - quota ngày: COUNT(ai_requests) của user từ 00:00 giờ Việt Nam (UTC+7, không DST) ≥
//     AI_MAX_REQUESTS_PER_USER ⇒ 429 AI_QUOTA_EXCEEDED. Mỗi attempt là một dòng, nên retry cũng tính quota.
//   - limiter cửa sổ cố định: 20/10 phút/user + 60/10 phút/IP ⇒ 429 RATE_LIMITED.
// Quota chỉ đọc (không tốn lượt khi bị chặn); limiter tăng bộ đếm nên chạy sau quota.
import type { PrismaClient } from "@/generated/prisma/client";
import { AppError } from "@/lib/http/errors";
import { limitRule } from "@/modules/security/limits";
import { enforce } from "@/modules/security/rate-limiter";

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Thời điểm 00:00 giờ Việt Nam của ngày chứa `now`, dưới dạng Date (UTC). */
export function startOfVietnamDay(now: Date): Date {
  const local = now.getTime() + VN_OFFSET_MS;
  return new Date(Math.floor(local / DAY_MS) * DAY_MS - VN_OFFSET_MS);
}

/** Số giây tới 00:00 giờ Việt Nam kế tiếp — giá trị Retry-After khi hết quota. */
export function secondsUntilNextVietnamDay(now: Date): number {
  const next = startOfVietnamDay(now).getTime() + DAY_MS;
  return Math.ceil((next - now.getTime()) / 1000);
}

/** Ném 429 AI_QUOTA_EXCEEDED khi user đã dùng hết `maxPerDay` lời gọi AI trong ngày (giờ VN). */
export async function assertAiQuota(db: PrismaClient, userId: string, maxPerDay: number, now: Date): Promise<void> {
  const used = await db.aiRequest.count({ where: { userId, createdAt: { gte: startOfVietnamDay(now) } } });
  if (used >= maxPerDay) {
    throw new AppError("AI_QUOTA_EXCEEDED", { retryAfterSec: secondsUntilNextVietnamDay(now) });
  }
}

/** Limiter AI theo user (từ session) và theo IP; vượt ngưỡng ⇒ 429 RATE_LIMITED kèm Retry-After. */
export async function enforceAiRateLimit(db: PrismaClient, userId: string, ip: string, now: Date): Promise<void> {
  await enforce(db, { ...limitRule("ai_user", userId), now });
  await enforce(db, { ...limitRule("ai_ip", ip), now });
}

/** Quota ngày rồi limiter — gọi ngay trước bước đầu tiên có thể dẫn tới lời gọi LLM. */
export async function guardAiCost(
  db: PrismaClient,
  args: { userId: string; ip: string; maxPerDay: number; now: Date },
): Promise<void> {
  await assertAiQuota(db, args.userId, args.maxPerDay, args.now);
  await enforceAiRateLimit(db, args.userId, args.ip, args.now);
}
