// Implements: FR-SEC-001, FR-DRAW-006, FR-ANA-003
// Bảng ngưỡng rate limit tập trung. Route chỉ chọn tên ngưỡng + subject (userId từ session hoặc IP),
// không tự đặt con số.
import { ipKey } from "@/lib/http/ip";

type LimitDef = { scope: "session" | "reading" | "ai" | "feedback"; by: "user" | "ip"; limit: number; windowSec: number };

const HOUR = 3600;
const TEN_MINUTES = 600;

export const LIMITS = {
  /** Tạo session ẩn danh: 30/giờ/IP (FR-SEC-001). */
  session_create_ip: { scope: "session", by: "ip", limit: 30, windowSec: HOUR },
  /** Tạo reading (kể cả daily): 20/giờ/user, 60/giờ/IP (FR-DRAW-006). */
  reading_create_user: { scope: "reading", by: "user", limit: 20, windowSec: HOUR },
  reading_create_ip: { scope: "reading", by: "ip", limit: 60, windowSec: HOUR },
  /** Interpret + follow-up: 20/10 phút/user, 60/10 phút/IP (FR-SEC-001). */
  ai_user: { scope: "ai", by: "user", limit: 20, windowSec: TEN_MINUTES },
  ai_ip: { scope: "ai", by: "ip", limit: 60, windowSec: TEN_MINUTES },
  /** Đánh giá luận giải 👍/👎: 30/giờ/user — đủ cho đổi ý nhiều lần, chặn spam ghi DB (FR-ANA-003, DESIGN §10). */
  feedback_user: { scope: "feedback", by: "user", limit: 30, windowSec: HOUR },
} as const satisfies Record<string, LimitDef>;

export type LimitName = keyof typeof LIMITS;
export type RateLimitRule = { key: string; limit: number; windowSec: number };

/**
 * Rule sẵn sàng truyền cho `hit`/`enforce`. `subject` là userId (lấy từ session, R9) với ngưỡng theo user,
 * hoặc IP thô với ngưỡng theo IP — IP được băm thành `ip:<sha256(ip)[:16]>`, không lưu IP thô.
 */
export function limitRule(name: LimitName, subject: string): RateLimitRule {
  const def: LimitDef = LIMITS[name];
  const id = def.by === "ip" ? `ip:${ipKey(subject)}` : `user:${subject}`;
  return { key: `${def.scope}:${id}`, limit: def.limit, windowSec: def.windowSec };
}
