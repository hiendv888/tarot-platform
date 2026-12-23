// Implements: FR-ADM-002, FR-ANA-002
// Facade cho page/route admin: lấy PrismaClient và bảng giá AI_PRICING_JSON từ cấu hình server-only,
// để app/ không import lib/db (DESIGN §7, boundary scan R9).
import { getConfig } from "@/lib/config";
import { getDb } from "@/lib/db";
import { getMetrics, type AdminMetrics, type MetricsRange } from "./metrics";

export function loadAdminMetrics(range: MetricsRange): Promise<AdminMetrics> {
  return getMetrics(getDb(), range, getConfig().aiPricing);
}
