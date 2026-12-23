// Implements: FR-ADM-001, FR-ADM-002, FR-ADM-003, FR-ANA-002
// GET /api/v1/admin/metrics?range=24h|7d|30d — số liệu tổng hợp, không nội dung người dùng.
// Kiểm lại Basic auth dù proxy.ts đã chặn (defense in depth): chưa cấu hình → 404, sai → 401.
import { z } from "zod";
import { parseQuery, withApi } from "@/lib/http/handler";
import { jsonError, jsonOk } from "@/lib/http/response";
import { loadAdminMetrics } from "@/modules/analytics/dashboard";
import { METRICS_RANGES } from "@/modules/analytics/metrics";
import { ADMIN_WWW_AUTHENTICATE } from "@/modules/security/admin-auth";
import { checkAdminRequest } from "@/modules/security/admin-guard";

const NO_STORE = "no-store";
const querySchema = z.object({ range: z.enum(METRICS_RANGES).default("7d") });

export const GET = withApi(async ({ req }) => {
  const auth = checkAdminRequest(req.headers.get("authorization"));
  if (auth !== "ok") {
    const res = jsonError(auth === "disabled" ? "NOT_FOUND" : "UNAUTHORIZED");
    if (auth === "denied") res.headers.set("www-authenticate", ADMIN_WWW_AUTHENTICATE);
    res.headers.set("cache-control", NO_STORE);
    return res;
  }
  const { range } = parseQuery(req, querySchema);
  return jsonOk(await loadAdminMetrics(range), { headers: { "cache-control": NO_STORE } });
});
