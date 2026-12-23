// Implements: FR-ADM-001, FR-ADM-004
// Proxy (Next.js 16) chặn /admin và /api/v1/admin/* bằng HTTP Basic auth trước khi render.
// Giữ tối giản: đọc env trực tiếp (không qua lib/config — Zod/`server-only` không dành cho proxy),
// không truy vấn DB. Page và route handler kiểm lại auth (defense in depth, DESIGN §7).
import { NextResponse, type NextRequest } from "next/server";
import { getClientIp, ipPrefix } from "@/lib/http/ip";
import { jsonError } from "@/lib/http/response";
import { log } from "@/lib/log";
import { ADMIN_WWW_AUTHENTICATE, adminCredentialsFromEnv, checkBasicAuth } from "@/modules/security/admin-auth";

const NO_STORE = "no-store";

export function proxy(request: NextRequest): Response {
  const result = checkBasicAuth(request.headers.get("authorization"), adminCredentialsFromEnv(process.env));
  // FR-ADM-004: kết quả + IP rút gọn (/24); không ghi header Authorization hay credential.
  const fields = { result, ipPrefix: ipPrefix(getClientIp(request)), route: request.nextUrl.pathname };
  if (result === "denied") log.warn("admin.access", fields);
  else log.info("admin.access", fields);

  if (result === "ok") return NextResponse.next();

  if (result === "disabled") {
    return new NextResponse("Not Found", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": NO_STORE },
    });
  }

  const isApi = request.nextUrl.pathname.startsWith("/api/");
  const res = isApi
    ? jsonError("UNAUTHORIZED")
    : new NextResponse("Cần xác thực.", { status: 401, headers: { "content-type": "text/plain; charset=utf-8" } });
  res.headers.set("www-authenticate", ADMIN_WWW_AUTHENTICATE);
  res.headers.set("cache-control", NO_STORE);
  return res;
}

export const config = {
  matcher: ["/admin/:path*", "/admin", "/api/v1/admin/:path*"],
};
