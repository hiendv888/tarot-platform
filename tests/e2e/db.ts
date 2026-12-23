// Implements: FR-OPS-001, FR-HIST-002, FR-ANA-003 — truy cập DB e2e (`tarot_e2e`) từ test runner: dọn dữ liệu người dùng giữa
// các lần chạy và kiểm hậu điều kiện (vd. reading bị xoá thật, không tạo reading khi chặn khủng hoảng).
// Chỉ chạm DB e2e riêng; giữ nguyên `tarot_cards` (deck seed).
import { Client } from "pg";

export const E2E_DATABASE_URL = process.env.E2E_DATABASE_URL ?? "postgresql://tarot:tarot@localhost:54329/tarot_e2e";

/** Thứ tự xoá theo khoá ngoại (bảng con trước). DELETE thay cho TRUNCATE: bảng nhỏ, không phải tạo lại file dữ liệu. */
const USER_TABLES = [
  "reading_feedback",
  "ai_requests",
  "conversation_messages",
  "reading_cards",
  "readings",
  "user_sessions",
  "users",
  "rate_limit_hits",
];

async function withDb<T>(fn: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: E2E_DATABASE_URL, connectionTimeoutMillis: 5_000, query_timeout: 30_000 });
  await db.connect();
  try {
    return await fn(db);
  } finally {
    await db.end();
  }
}

/** Xoá mọi dữ liệu người dùng (reading, session, rate limit) — gọi một lần trước cả suite. */
export async function resetUserData(): Promise<void> {
  await withDb(async (db) => {
    for (const table of USER_TABLES) await db.query(`DELETE FROM ${table}`);
  });
}

/**
 * Mọi request e2e đến từ cùng một IP: xoá bộ đếm rate limit trước mỗi test để ngưỡng theo IP (30 session/giờ)
 * không làm đỏ suite khi chạy lại. Rate limit có test riêng ở tầng integration (TC06).
 */
export async function clearRateLimits(): Promise<void> {
  await withDb((db) => db.query("DELETE FROM rate_limit_hits"));
}

/** Số dòng còn lại của một reading ở các bảng nội dung (reading, lá, hội thoại). */
export async function readingRowCount(readingId: string): Promise<number> {
  return withDb(async (db) => {
    const { rows } = await db.query<{ n: string }>(
      `SELECT (SELECT count(*) FROM readings WHERE id = $1::uuid)
            + (SELECT count(*) FROM reading_cards WHERE reading_id = $1::uuid)
            + (SELECT count(*) FROM conversation_messages WHERE reading_id = $1::uuid) AS n`,
      [readingId],
    );
    return Number(rows[0]?.n ?? 0);
  });
}
