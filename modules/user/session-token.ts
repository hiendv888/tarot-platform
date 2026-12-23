// Implements: FR-USER-001, FR-USER-003
// Session token ẩn danh: 256 bit CSPRNG trong cookie; DB chỉ lưu HMAC-SHA256(token, ANONYMOUS_SESSION_SECRET).
// Lộ DB không cho phép dựng lại cookie (DESIGN §2). Không log giá trị trả về của module này (R10).
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const HEX_DIGEST_PATTERN = /^[0-9a-f]{64}$/;

/** 32 byte từ CSPRNG, mã hoá base64url không padding → 43 ký tự. */
export function generateToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

/** HMAC-SHA256 dạng hex (64 ký tự) — giá trị duy nhất được lưu ở `user_sessions.token_hash`. */
export function hashToken(raw: string, key: string): string {
  return createHmac("sha256", key).update(raw, "utf8").digest("hex");
}

/** Token đúng định dạng do `generateToken` sinh; sai định dạng thì không cần truy vấn DB. */
export function isWellFormedToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_PATTERN.test(value);
}

/** So sánh hai digest hex trong thời gian hằng. */
export function safeEqualHex(a: string, b: string): boolean {
  if (!HEX_DIGEST_PATTERN.test(a) || !HEX_DIGEST_PATTERN.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}
