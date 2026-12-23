// Implements: FR-SEC-001, FR-READ-016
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

const HEXTET = /^[0-9a-f]{1,4}$/;
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function parseIpv4(s: string): number[] | null {
  const m = IPV4.exec(s);
  if (!m) return null;
  const octets = m.slice(1).map(Number);
  return octets.every((o) => o <= 255) ? octets : null;
}

/** 8 hextet của một địa chỉ IPv6 (mở rộng `::`, bỏ `[]` và zone `%…`, đuôi IPv4 nhúng); sai cú pháp → null. */
function parseIpv6(raw: string): number[] | null {
  let s = raw.trim().toLowerCase();
  if (s.startsWith("[")) {
    const end = s.indexOf("]");
    if (end < 0) return null;
    s = s.slice(1, end);
  }
  const zone = s.indexOf("%");
  if (zone >= 0) s = s.slice(0, zone);
  if (!s.includes(":")) return null;

  const lastColon = s.lastIndexOf(":");
  const tail = s.slice(lastColon + 1);
  if (tail.includes(".")) {
    const v4 = parseIpv4(tail);
    if (!v4) return null;
    s = `${s.slice(0, lastColon + 1)}${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`;
  }

  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const groups = [...head, ...rest];
  if (!groups.every((g) => HEXTET.test(g))) return null;
  const missing = 8 - groups.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  return [...head, ...Array<string>(missing).fill("0"), ...rest].map((g) => parseInt(g, 16));
}

/**
 * Chủ thể rate limit của một IP: IPv4 giữ nguyên; IPv4-mapped IPv6 (`::ffff:a.b.c.d`) quy về IPv4;
 * IPv6 khác gom theo /64 — một khách hàng thường giữ cả /64, đổi 64 bit cuối không được tính là IP mới.
 */
function rateLimitSubject(ip: string): string {
  const v6 = parseIpv6(ip);
  if (!v6) return ip;
  const mapped = v6.slice(0, 5).every((g) => g === 0) && v6[5] === 0xffff;
  if (mapped) return [v6[6] >> 8, v6[6] & 0xff, v6[7] >> 8, v6[7] & 0xff].join(".");
  return `${v6
    .slice(0, 4)
    .map((g) => g.toString(16))
    .join(":")}::/64`;
}

/** Khoá ẩn danh cho IP (IPv6 theo /64) — không lưu IP thô trong bảng rate limit. */
export function ipKey(ip: string): string {
  return createHash("sha256").update(rateLimitSubject(ip)).digest("hex").slice(0, 16);
}

/** Tiền tố /24 (IPv4) hoặc /48 (IPv6) để log mà không định danh cá nhân. */
export function ipPrefix(ip: string): string {
  if (ip.includes(":")) return ip.split(":").slice(0, 3).join(":") + "::/48";
  const parts = ip.split(".");
  return parts.length === 4 ? `${parts[0]}.${parts[1]}.${parts[2]}.0/24` : "unknown";
}
