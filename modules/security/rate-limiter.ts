// Implements: FR-SEC-001, FR-DRAW-006
// Rate limiter cửa sổ cố định trên PostgreSQL (không có Redis — DESIGN §2 rate_limit_hits).
// Một câu INSERT … ON CONFLICT DO UPDATE … RETURNING là đơn vị nguyên tử: N request đồng thời
// nhận N giá trị count khác nhau, nên đúng `limit` request được phép.
import { randomInt } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { AppError } from "@/lib/http/errors";
import { log } from "@/lib/log";

export type HitOptions = {
  key: string;
  limit: number;
  windowSec: number;
  /** Đồng hồ inject được cho test; mặc định thời điểm hiện tại. */
  now?: Date;
  /** Nguồn ngẫu nhiên [0, 1) cho việc dọn dòng cũ; inject để test xác định. */
  random?: () => number;
};

export type HitResult = { allowed: boolean; remaining: number; retryAfterSec: number; count: number };

const CLEANUP_PROBABILITY = 0.01;
const RETENTION_MS = 24 * 60 * 60 * 1000;
const RANDOM_SCALE = 1_000_000;

// CSPRNG thay cho Math.random (boundary scan R1 cấm Math.random trong modules/lib).
const defaultRandom = () => randomInt(0, RANDOM_SCALE) / RANDOM_SCALE;

export function windowStartFor(now: Date, windowSec: number): Date {
  const windowMs = windowSec * 1000;
  return new Date(Math.floor(now.getTime() / windowMs) * windowMs);
}

/** Ghi một lần truy cập cho `key` và cho biết còn được phép hay không. */
export async function hit(db: PrismaClient, opts: HitOptions): Promise<HitResult> {
  if (!Number.isInteger(opts.limit) || opts.limit < 1) throw new RangeError("limit must be a positive integer");
  if (!Number.isInteger(opts.windowSec) || opts.windowSec < 1) throw new RangeError("windowSec must be a positive integer");
  const now = opts.now ?? new Date();
  const windowStart = windowStartFor(now, opts.windowSec);

  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO rate_limit_hits (key, window_start, count)
    VALUES (${opts.key}, ${windowStart}, 1)
    ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limit_hits.count + 1
    RETURNING count`;
  const count = Number(rows[0]?.count);
  if (!Number.isFinite(count)) throw new Error("rate limiter returned no count");

  if ((opts.random ?? defaultRandom)() < CLEANUP_PROBABILITY) await cleanup(db, now);

  const allowed = count <= opts.limit;
  const windowEndMs = windowStart.getTime() + opts.windowSec * 1000;
  return {
    allowed,
    count,
    remaining: Math.max(0, opts.limit - count),
    retryAfterSec: allowed ? 0 : Math.max(1, Math.ceil((windowEndMs - now.getTime()) / 1000)),
  };
}

/** Như `hit`, nhưng ném 429 RATE_LIMITED (withApi đặt header Retry-After) khi vượt ngưỡng. */
export async function enforce(db: PrismaClient, opts: HitOptions): Promise<HitResult> {
  const result = await hit(db, opts);
  if (!result.allowed) throw new AppError("RATE_LIMITED", { retryAfterSec: result.retryAfterSec });
  return result;
}

async function cleanup(db: PrismaClient, now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - RETENTION_MS);
  try {
    const deleted = await db.$executeRaw`DELETE FROM rate_limit_hits WHERE window_start < ${cutoff}`;
    log.info("rate_limit.cleanup", { count: deleted });
  } catch (err) {
    // Dọn dẹp là việc phụ: lỗi ở đây không được làm hỏng request đang được phép, nhưng phải để lại dấu vết.
    log.warn("rate_limit.cleanup_failed", { errorName: err instanceof Error ? err.name : typeof err });
  }
}
