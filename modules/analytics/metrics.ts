// Implements: FR-ADM-002, FR-ADM-003, FR-ADM-005, FR-ANA-001, FR-ANA-002
// Metric tổng hợp cho /admin từ `readings` + `ai_requests` + `reading_feedback` bằng aggregate SQL. Chỉ đọc cột số
// liệu (status, request_type, model, prompt_version, rating, token, latency, created_at/updated_at) — không bao giờ
// chọn question, interpretation, conversation_messages hay user_id (R5). Không import next/*.
// Dòng STARTED (lời gọi đang chạy, hoặc mồ côi do process chết giữa chừng) đếm riêng là `inFlight`: vẫn nằm
// trong tổng request/byType/chi phí (token 0) nhưng không tính là thành công/lỗi, không vào latency/tỉ lệ lỗi.
import type { PrismaClient } from "@/generated/prisma/client";

export const METRICS_RANGES = ["24h", "7d", "30d"] as const;
export type MetricsRange = (typeof METRICS_RANGES)[number];

const HOUR_MS = 3_600_000;
const RANGE_MS: Record<MetricsRange, number> = { "24h": 24 * HOUR_MS, "7d": 7 * 24 * HOUR_MS, "30d": 30 * 24 * HOUR_MS };

/** USD / 1 triệu token; `input` áp cho phần input không cache, `cached` cho phần cache (FR-ANA-002). */
export type ModelPrice = { readonly input: number; readonly output: number; readonly cached: number };
export type PricingTable = Readonly<Record<string, ModelPrice>>;

export type TokenUsage = { inputTokens: number; outputTokens: number; cachedTokens: number };
export type ModelUsage = TokenUsage & { model: string; requests: number };
export type ModelCost = ModelUsage & { estimatedUsd: number | null };
export type CostSummary = {
  /** Tổng chi phí của các model có giá; `null` khi có request nhưng không model nào có giá. */
  estimatedUsd: number | null;
  /** Số request của model không có trong bảng giá — hiển thị cạnh tổng để không báo thiếu âm thầm. */
  unpricedRequests: number;
  byModel: ModelCost[];
};

/** Đánh giá 👍/👎 của một cặp prompt_version + model; `helpfulRate` = up / (up + down). */
export type FeedbackByVersion = { promptVersion: string; model: string; up: number; down: number; helpfulRate: number | null };
export type FeedbackSummary = {
  up: number;
  down: number;
  /** up / (up + down); `null` khi chưa có đánh giá trong cửa sổ. */
  helpfulRate: number | null;
  byVersion: FeedbackByVersion[];
};

export type AdminMetrics = {
  range: MetricsRange;
  readings: { total: number; completed: number; failed: number; blocked: number };
  aiRequests: {
    /** Mọi dòng trong cửa sổ, kể cả `inFlight`. */
    total: number;
    succeeded: number;
    failed: number;
    /** Dòng STARTED: đang gọi LLM hoặc mồ côi (process chết trước khi ghi kết quả). */
    inFlight: number;
    /** failed / (succeeded + failed); `null` khi chưa có request nào kết thúc. */
    errorRate: number | null;
    byType: { initial_interpretation: number; follow_up: number };
  };
  tokens: {
    input: number;
    output: number;
    cached: number;
    /** TB (input + output) của các lời gọi luận giải đầu thành công; `null` khi chưa có. */
    avgPerCompletedReading: number | null;
  };
  latencyMs: { avg: number | null; p95: number | null };
  cost: CostSummary;
  /** Đánh giá luận giải có `updated_at` trong cửa sổ (lựa chọn mới nhất của mỗi reading) — FR-ADM-005. */
  feedback: FeedbackSummary;
};

const roundUsd = (usd: number): number => Math.round(usd * 1e6) / 1e6;

/** ((input − cached) × giá input + cached × giá cached + output × giá output) / 10⁶; không có giá → `null`. */
export function estimateCostUsd(usage: TokenUsage, price: ModelPrice | undefined): number | null {
  if (!price) return null;
  const uncachedInput = Math.max(usage.inputTokens - usage.cachedTokens, 0);
  return roundUsd((uncachedInput * price.input + usage.cachedTokens * price.cached + usage.outputTokens * price.output) / 1e6);
}

/** Giá của model nếu bảng giá có khoá đó (không lấy nhầm thành viên của Object.prototype). */
function priceOf(pricing: PricingTable, model: string): ModelPrice | undefined {
  return Object.hasOwn(pricing, model) ? pricing[model] : undefined;
}

export function summarizeCost(rows: readonly ModelUsage[], pricing: PricingTable): CostSummary {
  const byModel = rows.map((row) => ({ ...row, estimatedUsd: estimateCostUsd(row, priceOf(pricing, row.model)) }));
  const priced = byModel.filter((row) => row.estimatedUsd !== null);
  const unpricedRequests = byModel.filter((row) => row.estimatedUsd === null).reduce((n, row) => n + row.requests, 0);
  const estimatedUsd =
    byModel.length > 0 && priced.length === 0 ? null : roundUsd(priced.reduce((sum, row) => sum + (row.estimatedUsd ?? 0), 0));
  return { estimatedUsd, unpricedRequests, byModel };
}

type AiAggregateRow = {
  total: number;
  succeeded: number;
  failed: number;
  in_flight: number;
  initial: number;
  follow_up: number;
  input_tokens: number;
  output_tokens: number;
  cached_tokens: number;
  avg_tokens_interpretation: number | null;
  latency_avg: number | null;
  latency_p95: number | null;
};

type ModelAggregateRow = {
  model: string;
  requests: number;
  input_tokens: number;
  output_tokens: number;
  cached_tokens: number;
};

type FeedbackAggregateRow = { prompt_version: string; model: string; up: number; down: number };

const num = (v: unknown): number => Number(v ?? 0);
const helpfulRate = (up: number, down: number): number | null => (up + down > 0 ? up / (up + down) : null);

function summarizeFeedback(rows: readonly FeedbackAggregateRow[]): FeedbackSummary {
  const byVersion = rows.map((r) => {
    const up = num(r.up);
    const down = num(r.down);
    return { promptVersion: r.prompt_version, model: r.model, up, down, helpfulRate: helpfulRate(up, down) };
  });
  const up = byVersion.reduce((n, r) => n + r.up, 0);
  const down = byVersion.reduce((n, r) => n + r.down, 0);
  return { up, down, helpfulRate: helpfulRate(up, down), byVersion };
}
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/**
 * Metric trong cửa sổ `[now − range, now]` theo `created_at`.
 * `pricing` lấy từ `AI_PRICING_JSON` (lib/config); `now` inject được cho test.
 */
export async function getMetrics(
  db: PrismaClient,
  range: MetricsRange,
  pricing: PricingTable,
  now: Date = new Date(),
): Promise<AdminMetrics> {
  const since = new Date(now.getTime() - RANGE_MS[range]);

  const [readingGroups, aiRows, modelRows, feedbackRows] = await Promise.all([
    db.reading.groupBy({
      by: ["status"],
      where: { createdAt: { gte: since, lte: now } },
      _count: { _all: true },
    }),
    db.$queryRaw<AiAggregateRow[]>`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE status = 'SUCCEEDED')::int AS succeeded,
        COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed,
        COUNT(*) FILTER (WHERE status = 'STARTED')::int AS in_flight,
        COUNT(*) FILTER (WHERE request_type = 'initial_interpretation')::int AS initial,
        COUNT(*) FILTER (WHERE request_type = 'follow_up')::int AS follow_up,
        COALESCE(SUM(input_tokens), 0)::float8 AS input_tokens,
        COALESCE(SUM(output_tokens), 0)::float8 AS output_tokens,
        COALESCE(SUM(cached_tokens), 0)::float8 AS cached_tokens,
        (AVG(input_tokens + output_tokens)
          FILTER (WHERE status = 'SUCCEEDED' AND request_type = 'initial_interpretation'))::float8 AS avg_tokens_interpretation,
        (AVG(latency_ms) FILTER (WHERE status <> 'STARTED'))::float8 AS latency_avg,
        (percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE status <> 'STARTED'))::float8 AS latency_p95
      FROM ai_requests
      WHERE created_at >= ${since} AND created_at <= ${now}`,
    db.$queryRaw<ModelAggregateRow[]>`
      SELECT
        model,
        COUNT(*)::int AS requests,
        COALESCE(SUM(input_tokens), 0)::float8 AS input_tokens,
        COALESCE(SUM(output_tokens), 0)::float8 AS output_tokens,
        COALESCE(SUM(cached_tokens), 0)::float8 AS cached_tokens
      FROM ai_requests
      WHERE created_at >= ${since} AND created_at <= ${now}
      GROUP BY model
      ORDER BY model`,
    // Lọc theo updated_at: đánh giá đổi ý gần đây được tính trong cửa sổ hiện tại với lựa chọn mới nhất.
    db.$queryRaw<FeedbackAggregateRow[]>`
      SELECT
        prompt_version,
        model,
        COUNT(*) FILTER (WHERE rating = 1)::int AS up,
        COUNT(*) FILTER (WHERE rating = -1)::int AS down
      FROM reading_feedback
      WHERE updated_at >= ${since} AND updated_at <= ${now}
      GROUP BY prompt_version, model
      ORDER BY prompt_version, model`,
  ]);

  const readingCount = (status: string) => readingGroups.find((g) => g.status === status)?._count._all ?? 0;
  const ai = aiRows[0];
  const total = num(ai?.total);
  const succeeded = num(ai?.succeeded);
  const failed = num(ai?.failed);
  const finished = succeeded + failed;

  return {
    range,
    readings: {
      total: readingGroups.reduce((n, g) => n + g._count._all, 0),
      completed: readingCount("COMPLETED"),
      failed: readingCount("FAILED"),
      blocked: readingCount("BLOCKED_SAFETY"),
    },
    aiRequests: {
      total,
      succeeded,
      failed,
      inFlight: num(ai?.in_flight),
      errorRate: finished > 0 ? failed / finished : null,
      byType: { initial_interpretation: num(ai?.initial), follow_up: num(ai?.follow_up) },
    },
    tokens: {
      input: num(ai?.input_tokens),
      output: num(ai?.output_tokens),
      cached: num(ai?.cached_tokens),
      avgPerCompletedReading: numOrNull(ai?.avg_tokens_interpretation),
    },
    latencyMs: { avg: numOrNull(ai?.latency_avg), p95: numOrNull(ai?.latency_p95) },
    cost: summarizeCost(
      modelRows.map((r) => ({
        model: r.model,
        requests: num(r.requests),
        inputTokens: num(r.input_tokens),
        outputTokens: num(r.output_tokens),
        cachedTokens: num(r.cached_tokens),
      })),
      pricing,
    ),
    feedback: summarizeFeedback(feedbackRows),
  };
}
