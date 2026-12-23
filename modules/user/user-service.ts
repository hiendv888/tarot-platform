// Implements: FR-USER-004, FR-USER-007, FR-SEC-005
// Hồ sơ, cài đặt và xoá dữ liệu của user ẩn danh. Mọi hàm nhận `userId` đã lấy từ session (R9) và
// PrismaClient qua tham số.
import type { PrismaClient } from "@/generated/prisma/client";
import { log } from "@/lib/log";
import { readPreferences, type Preferences, type PreferencesPatch } from "./preferences";

export type UserProfile = { id: string; created_at: string; preferences: Preferences };

/** `{ id, created_at, preferences }` của user, hoặc `null` khi user không còn tồn tại. */
export async function getUserProfile(db: PrismaClient, userId: string): Promise<UserProfile | null> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, createdAt: true, preferences: true },
  });
  if (!user) return null;
  return { id: user.id, created_at: user.createdAt.toISOString(), preferences: readPreferences(user.preferences) };
}

/**
 * Merge `patch` (đã validate strict) vào `users.preferences` bằng toán tử JSONB `||` trong một câu UPDATE,
 * nên hai PATCH đồng thời không ghi đè lẫn nhau. Trả `null` khi user không tồn tại.
 */
export async function updatePreferences(db: PrismaClient, userId: string, patch: PreferencesPatch): Promise<Preferences | null> {
  const rows = await db.$queryRaw<{ preferences: unknown }[]>`
    UPDATE users SET preferences = preferences || ${JSON.stringify(patch)}::jsonb
    WHERE id = ${userId}::uuid
    RETURNING preferences`;
  return rows.length > 0 ? readPreferences(rows[0].preferences) : null;
}

export type DeletedUserData = { deleted: boolean; readings: number; messages: number; sessions: number };

/**
 * Xoá cứng user và mọi dữ liệu của user (R5, FR-SEC-005). Trong một transaction: xoá `users` →
 * CASCADE `user_sessions`, `readings` (→ `reading_cards`, `conversation_messages`, `reading_feedback`),
 * `conversation_messages`, `reading_feedback`;
 * `ai_requests` của user (theo `user_id` hoặc reading của user) được gỡ `user_id`/`reading_id` và xoá
 * `idempotency_key` (key mang id reading hoặc chuỗi client đặt — R5) trước khi xoá user; FK ON DELETE SET NULL
 * là lưới an toàn. Số liệu chi phí (token, latency, status) giữ lại. Gọi lại khi user đã bị xoá là no-op.
 */
export async function deleteUserData(db: PrismaClient, userId: string): Promise<DeletedUserData> {
  const result = await db.$transaction(async (tx) => {
    const readings = await tx.reading.count({ where: { userId } });
    const messages = await tx.conversationMessage.count({ where: { userId } });
    const sessions = await tx.userSession.count({ where: { userId } });
    await tx.aiRequest.updateMany({
      where: { OR: [{ userId }, { reading: { userId } }] },
      data: { userId: null, readingId: null, idempotencyKey: null },
    });
    const { count } = await tx.user.deleteMany({ where: { id: userId } });
    return { deleted: count > 0, readings, messages, sessions };
  });
  // Chỉ số đếm — không id, không nội dung (R5, R12).
  if (result.deleted) log.info("user.data_deleted", { count: result.readings });
  return result;
}
