// Implements: FR-SEC-001
import { createHash } from "node:crypto";

/** IP client theo header proxy của Vercel; phần tử đầu của x-forwarded-for. */
export function getClientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) {
    const first = fwd.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.headers.get("x-real-ip")?.trim() || "0.0.0.0";
}

/** Khoá ẩn danh cho IP — không lưu IP thô trong bảng rate limit. */
export function ipKey(ip: string): string {
  return createHash("sha256").update(ip).digest("hex").slice(0, 16);
}

/** Tiền tố /24 (IPv4) hoặc /48 (IPv6) để log mà không định danh cá nhân. */
export function ipPrefix(ip: string): string {
  if (ip.includes(":")) return ip.split(":").slice(0, 3).join(":") + "::/48";
  const parts = ip.split(".");
  return parts.length === 4 ? `${parts[0]}.${parts[1]}.${parts[2]}.0/24` : "unknown";
}
