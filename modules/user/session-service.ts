// Implements: FR-USER-001, FR-USER-003, FR-USER-005, FR-USER-006, FR-USER-008
// Vòng đời session ẩn danh. Nhận PrismaClient qua tham số (test inject DB thật); không import next/*.
import type { PrismaClient } from "@/generated/prisma/client";
import { AppError } from "@/lib/http/errors";
import { generateToken, hashToken, isWellFormedToken, safeEqualHex } from "./session-token";

export const MAX_ACTIVE_SESSIONS = 5;
export const SESSION_TTL_SEC = 365 * 24 * 60 * 60;
const LAST_ACTIVE_THROTTLE_MS = 60 * 60 * 1000;

export type ResolvedSession = { sessionId: string; user: { id: string } };
export type CreatedSession = {
  /** Token thô — chỉ để ghi vào cookie, không log, không trả trong body (R10). */
  token: string;
  sessionId: string;
  userId: string;
  userCreated: boolean;
  expiresAt: Date;
};

type Clock = { now?: Date };

/**
 * Token → user. Token thiếu, sai định dạng, không tồn tại, hết hạn hoặc đã thu hồi đều trả `null`
 * như nhau (FR-USER-003). Cập nhật `last_active_at` tối đa một lần mỗi giờ (FR-USER-008).
 */
export async function resolveSession(
  db: PrismaClient,
  raw: string | null | undefined,
  opts: { secret: string } & Clock,
): Promise<ResolvedSession | null> {
  if (!isWellFormedToken(raw)) return null;
  const now = opts.now ?? new Date();
  const digest = hashToken(raw, opts.secret);
  const session = await db.userSession.findUnique({
    where: { tokenHash: digest },
    select: { id: true, tokenHash: true, expiresAt: true, revokedAt: true, user: { select: { id: true, lastActiveAt: true } } },
  });
  if (!session || !safeEqualHex(session.tokenHash, digest)) return null;
  if (session.revokedAt || session.expiresAt.getTime() <= now.getTime()) return null;

  const staleBefore = new Date(now.getTime() - LAST_ACTIVE_THROTTLE_MS);
  if (session.user.lastActiveAt.getTime() <= staleBefore.getTime()) {
    // Điều kiện nằm trong WHERE nên request đồng thời chỉ ghi một lần.
    await db.user.updateMany({
      where: { id: session.user.id, lastActiveAt: { lte: staleBefore } },
      data: { lastActiveAt: now },
    });
  }
  return { sessionId: session.id, user: { id: session.user.id } };
}

/**
 * Tạo session mới (và user mới khi không truyền `userId`). Giữ tối đa 5 session còn hiệu lực cho mỗi user:
 * session cũ nhất bị thu hồi (FR-USER-006). Khoá hàng `users` để hai lần tạo đồng thời không vượt ngưỡng.
 */
export async function createSession(
  db: PrismaClient,
  opts: { secret: string; userId?: string } & Clock,
): Promise<CreatedSession> {
  const now = opts.now ?? new Date();
  const token = generateToken();
  const tokenHash = hashToken(token, opts.secret);
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SEC * 1000);
  const existingUserId = opts.userId;

  return db.$transaction(async (tx) => {
    let ownerId: string;
    if (existingUserId === undefined) {
      ownerId = (await tx.user.create({ data: { createdAt: now, lastActiveAt: now }, select: { id: true } })).id;
    } else {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM users WHERE id = ${existingUserId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw new AppError("NOT_FOUND");
      ownerId = existingUserId;
    }

    const session = await tx.userSession.create({
      data: { userId: ownerId, tokenHash, createdAt: now, expiresAt },
      select: { id: true },
    });

    const overflow = await tx.userSession.findMany({
      where: { userId: ownerId, revokedAt: null, expiresAt: { gt: now } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: MAX_ACTIVE_SESSIONS,
      select: { id: true },
    });
    const toRevoke = overflow.map((s) => s.id).filter((id) => id !== session.id);
    if (toRevoke.length > 0) {
      await tx.userSession.updateMany({ where: { id: { in: toRevoke }, revokedAt: null }, data: { revokedAt: now } });
    }

    return { token, sessionId: session.id, userId: ownerId, userCreated: existingUserId === undefined, expiresAt };
  });
}

/** Đặt `revoked_at` nếu session còn hiệu lực. Trả `false` khi đã thu hồi trước đó hoặc không tồn tại. */
export async function revokeSession(db: PrismaClient, sessionId: string, opts: Clock = {}): Promise<boolean> {
  const { count } = await db.userSession.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: opts.now ?? new Date() },
  });
  return count > 0;
}
