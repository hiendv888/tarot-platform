// Implements: FR-ADM-001
// HTTP Basic auth cho /admin và /api/v1/admin/*. Dùng chung cho proxy.ts (chặn sớm) và page/route
// (kiểm lại — defense in depth). Không import lib/config: proxy không chạy trong môi trường `server-only`.
// Không bao giờ log hay trả về credential (R10).
import { createHash, timingSafeEqual } from "node:crypto";

export type AdminCredentials = { username?: string | undefined; password?: string | undefined };
export type AdminAuthResult = "disabled" | "denied" | "ok";

/** Header challenge của 401 (RFC 7617). */
export const ADMIN_WWW_AUTHENTICATE = 'Basic realm="tarot-admin", charset="UTF-8"';

/** Header dài bất thường bị từ chối trước khi decode. */
const MAX_HEADER_LENGTH = 1024;

const normalize = (v: string | undefined): string | undefined => {
  const trimmed = v?.trim();
  return trimmed ? trimmed : undefined;
};

/** Đọc `ADMIN_USERNAME`/`ADMIN_PASSWORD` từ env, trim và coi chuỗi trống là chưa cấu hình (giống lib/config). */
export function adminCredentialsFromEnv(env: Readonly<Record<string, string | undefined>>): AdminCredentials {
  return { username: normalize(env.ADMIN_USERNAME), password: normalize(env.ADMIN_PASSWORD) };
}

const digest = (value: string): Buffer => createHash("sha256").update(value, "utf8").digest();

/** So sánh constant-time: băm SHA-256 hai phía để độ dài luôn bằng nhau, không lộ độ dài qua thời gian. */
function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b));
}

function parseBasic(header: string | null | undefined): { user: string; pass: string } | null {
  if (!header || header.length > MAX_HEADER_LENGTH) return null;
  const match = /^basic\s+([A-Za-z0-9+/=]+)\s*$/i.exec(header.trim());
  if (!match) return null;
  const decoded = Buffer.from(match[1], "base64").toString("utf8");
  const sep = decoded.indexOf(":");
  if (sep < 0) return null;
  return { user: decoded.slice(0, sep), pass: decoded.slice(sep + 1) };
}

/**
 * Kết quả kiểm Basic auth:
 * - `disabled`: env thiếu username hoặc password → admin tắt (caller trả 404);
 * - `denied`: thiếu header, header sai dạng hoặc credential không khớp (caller trả 401);
 * - `ok`: khớp cả hai.
 */
export function checkBasicAuth(header: string | null | undefined, creds: AdminCredentials): AdminAuthResult {
  const username = normalize(creds.username);
  const password = normalize(creds.password);
  if (!username || !password) return "disabled";
  const given = parseBasic(header);
  if (!given) return "denied";
  // Không short-circuit: luôn so sánh cả hai để thời gian không phụ thuộc vào việc user đúng hay sai.
  const userOk = safeEqual(given.user, username);
  const passOk = safeEqual(given.pass, password);
  return userOk && passOk ? "ok" : "denied";
}
