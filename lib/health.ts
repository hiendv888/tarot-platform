// Implements: FR-OPS-005, NFR-OPS-004
// Health check cho smoke test và uptime monitor (truy vấn DB giữ Supabase Free không bị pause).
// Không trả giá trị cấu hình hay chi tiết lỗi.
import "server-only";
import { aiConfig, getConfig } from "@/lib/config";
import { getDb } from "@/lib/db";
import { log } from "@/lib/log";
import { getCatalog } from "@/modules/tarot";

type Check = "ok" | "degraded";
export type HealthBody = { status: Check; db: Check; deck: Check; ai: "ok" | "not_configured" };

export type HealthDeps = {
  pingDb: () => Promise<unknown>;
  deckComplete: () => boolean;
  aiEnabled: () => boolean;
  timeoutMs?: number;
};

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("timeout")), ms)))]);
  } finally {
    clearTimeout(timer);
  }
}

export async function computeHealth(deps: HealthDeps): Promise<{ httpStatus: number; body: HealthBody }> {
  let db: Check = "ok";
  try {
    await withTimeout(deps.pingDb(), deps.timeoutMs ?? 2000);
  } catch (err) {
    db = "degraded";
    log.warn("health.db_degraded", { errorName: err instanceof Error ? err.name : "unknown" });
  }
  const deck: Check = deps.deckComplete() ? "ok" : "degraded";
  let ai: HealthBody["ai"] = "not_configured";
  try {
    ai = deps.aiEnabled() ? "ok" : "not_configured";
  } catch {
    ai = "not_configured";
  }
  const status: Check = db === "ok" && deck === "ok" ? "ok" : "degraded";
  return { httpStatus: status === "ok" ? 200 : 503, body: { status, db, deck, ai } };
}

export function getHealth() {
  return computeHealth({
    pingDb: () => getDb().$queryRaw`SELECT 1`,
    deckComplete: () => getCatalog().isComplete,
    aiEnabled: () => aiConfig(getConfig()).enabled,
  });
}
