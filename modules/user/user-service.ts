// Implements: FR-USER-004
// Hồ sơ user ẩn danh. Mọi hàm nhận `userId` đã lấy từ session (R9) và PrismaClient qua tham số.
import type { PrismaClient } from "@/generated/prisma/client";

export type UserProfile = { id: string; created_at: string; preferences: Record<string, unknown> };

function asPreferences(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** `{ id, created_at, preferences }` của user, hoặc `null` khi user không còn tồn tại. */
export async function getUserProfile(db: PrismaClient, userId: string): Promise<UserProfile | null> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, createdAt: true, preferences: true },
  });
  if (!user) return null;
  return { id: user.id, created_at: user.createdAt.toISOString(), preferences: asPreferences(user.preferences) };
}
