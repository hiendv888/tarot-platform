// Implements: FR-USER-001, FR-USER-002, FR-USER-003, FR-USER-005, FR-SEC-001
// Lớp cookie mỏng giữa Next (`cookies()`) và modules/user. Người dùng hiện tại chỉ được xác định từ
// cookie `tarot_sid` ở server — không bao giờ từ body/query/header do client gửi (R9).
// Token thô chỉ đi vào cookie; không log, không trả trong body (R10).
import "server-only";
import { cookies } from "next/headers";
import type { PrismaClient } from "@/generated/prisma/client";
import { getConfig } from "@/lib/config";
import { getDb } from "@/lib/db";
import { log } from "@/lib/log";
import { limitRule } from "@/modules/security/limits";
import { enforce } from "@/modules/security/rate-limiter";
import {
  createSession,
  resolveSession,
  revokeSession,
  SESSION_TTL_SEC,
  type ResolvedSession,
} from "@/modules/user/session-service";

export const SESSION_COOKIE = "tarot_sid";

export type SessionCookieOptions = {
  httpOnly: true;
  sameSite: "lax";
  path: "/";
  maxAge: number;
  secure: boolean;
};

/** Phần con của cookie store Next (`await cookies()`) mà lớp này dùng — test truyền bản giả lập. */
export interface CookieJar {
  get(name: string): { value: string } | undefined;
  set(name: string, value: string, options: SessionCookieOptions): unknown;
}

export type SessionContext = {
  jar: CookieJar;
  db: PrismaClient;
  secret: string;
  isProduction: boolean;
  now?: Date;
};

export type SessionUser = { id: string };

export function sessionCookieOptions(isProduction: boolean, maxAge: number = SESSION_TTL_SEC): SessionCookieOptions {
  return { httpOnly: true, sameSite: "lax", path: "/", maxAge, secure: isProduction };
}

/** Đọc session từ cookie; không bao giờ tạo user hay ghi cookie. */
export async function readSessionFrom(ctx: SessionContext): Promise<ResolvedSession | null> {
  const raw = ctx.jar.get(SESSION_COOKIE)?.value;
  if (!raw) return null;
  return resolveSession(ctx.db, raw, { secret: ctx.secret, now: ctx.now });
}

/**
 * Có session hợp lệ → trả user hiện tại. Không có → áp limiter tạo session (30/giờ/IP), tạo user + session,
 * ghi cookie. Thứ tự này bảo đảm request bị 429 không tạo dòng nào và không set cookie.
 */
export async function ensureSessionFrom(ctx: SessionContext, ip: string): Promise<{ id: string; created: boolean }> {
  const existing = await readSessionFrom(ctx);
  if (existing) return { id: existing.user.id, created: false };

  await enforce(ctx.db, { ...limitRule("session_create_ip", ip), now: ctx.now });
  const created = await createSession(ctx.db, { secret: ctx.secret, now: ctx.now });
  ctx.jar.set(SESSION_COOKIE, created.token, sessionCookieOptions(ctx.isProduction));
  log.info("session.created", { userId: created.userId });
  return { id: created.userId, created: true };
}

/** Thu hồi session hiện tại (nếu có) và xoá cookie; dữ liệu của user giữ nguyên. */
export async function endSessionFrom(ctx: SessionContext): Promise<void> {
  const current = await readSessionFrom(ctx);
  if (current && (await revokeSession(ctx.db, current.sessionId, { now: ctx.now }))) {
    log.info("session.revoked", { userId: current.user.id });
  }
  clearSessionCookieIn(ctx.jar, ctx.isProduction);
}

export function clearSessionCookieIn(jar: CookieJar, isProduction: boolean): void {
  jar.set(SESSION_COOKIE, "", sessionCookieOptions(isProduction, 0));
}

// --- Bản gắn với runtime Next: dùng trong route handler / server component. ---

async function runtimeContext(): Promise<SessionContext> {
  // getConfig trước: thiếu ANONYMOUS_SESSION_SECRET → ConfigError → 503, không cookie nào được set (FR-OPS-002).
  const cfg = getConfig();
  return { jar: await cookies(), db: getDb(), secret: cfg.sessionSecret, isProduction: cfg.isProduction };
}

/** User của session hiện tại hoặc `null`. Chỉ đọc — không tạo user, không ghi cookie. */
export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await readSessionFrom(await runtimeContext());
  return session ? { id: session.user.id } : null;
}

/** User của session hiện tại; chưa có thì tạo (có rate limit theo IP) và set cookie. Chỉ gọi trong route handler. */
export async function ensureSessionUser(ip: string): Promise<{ id: string; created: boolean }> {
  return ensureSessionFrom(await runtimeContext(), ip);
}

/** Thu hồi session hiện tại và xoá cookie. Chỉ gọi trong route handler. */
export async function revokeCurrentSession(): Promise<void> {
  await endSessionFrom(await runtimeContext());
}

/** Xoá cookie session (ví dụ sau khi xoá toàn bộ dữ liệu). Chỉ gọi trong route handler. */
export async function clearSessionCookie(): Promise<void> {
  const cfg = getConfig();
  clearSessionCookieIn(await cookies(), cfg.isProduction);
}
