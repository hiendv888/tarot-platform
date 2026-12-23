// Implements: FR-ADM-002, FR-ADM-003, FR-ADM-005, FR-ANA-001, FR-ANA-002
// Dashboard admin: stat tile + bảng chi phí theo model + đánh giá luận giải theo prompt_version/model. Chỉ nhận số
// liệu tổng hợp (AdminMetrics) — không có prop nào mang câu hỏi, nội dung luận giải hay id user (R5).
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { METRICS_RANGES, type AdminMetrics, type FeedbackSummary, type MetricsRange } from "@/modules/analytics/metrics";

const DASH = "—";
const intFmt = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
const pctFmt = new Intl.NumberFormat("vi-VN", { style: "percent", maximumFractionDigits: 1 });
const usdFmt = new Intl.NumberFormat("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 4 });

const int = (n: number | null) => (n === null ? DASH : intFmt.format(n));
const ms = (n: number | null) => (n === null ? DASH : `${intFmt.format(n)} ms`);
const pct = (n: number | null) => (n === null ? DASH : pctFmt.format(n));
const usd = (n: number | null) => (n === null ? DASH : `${usdFmt.format(n)} USD`);
const unpricedNote = (n: number) => `chưa định giá ${intFmt.format(n)} request`;

const RANGE_LABEL: Record<MetricsRange, string> = { "24h": "24 giờ", "7d": "7 ngày", "30d": "30 ngày" };

export function RangeSwitch({ active }: { active: MetricsRange }) {
  return (
    <nav aria-label="Khoảng thời gian" className="flex flex-wrap gap-2">
      {METRICS_RANGES.map((range) => {
        const current = range === active;
        return (
          <Link
            key={range}
            href={`/admin?range=${range}`}
            prefetch={false}
            aria-current={current ? "page" : undefined}
            className={[
              "inline-flex min-h-11 items-center rounded-full border px-4 text-sm transition-colors",
              "focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-gold",
              current ? "border-gold bg-surface-raised text-text" : "border-line text-text-muted hover:text-text",
            ].join(" ")}
          >
            {RANGE_LABEL[range]}
          </Link>
        );
      })}
    </nav>
  );
}

function StatTile({ label, value, detail, warn }: { label: string; value: string; detail?: string; warn?: boolean }) {
  return (
    <Card as="article" className="flex flex-col gap-2">
      <h3 className="font-body text-sm font-medium text-text-muted">{label}</h3>
      <p className="font-body text-3xl font-semibold tabular-nums text-text">{value}</p>
      {detail ? (
        <p className={`text-sm ${warn ? "text-gold" : "text-text-muted"}`}>
          {warn ? (
            <span aria-hidden="true" className="mr-1 font-semibold">
              !
            </span>
          ) : null}
          {detail}
        </p>
      ) : null}
    </Card>
  );
}

export function MetricsDashboard({ metrics }: { metrics: AdminMetrics }) {
  const { readings, aiRequests, tokens, latencyMs, cost, feedback } = metrics;
  const hasUnpriced = cost.unpricedRequests > 0;
  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="admin-tiles-title" className="flex flex-col gap-4">
        <h2 id="admin-tiles-title" className="text-2xl text-text">
          Tổng quan {RANGE_LABEL[metrics.range]} gần nhất
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <StatTile
            label="Tổng reading"
            value={int(readings.total)}
            detail={`Hoàn tất ${int(readings.completed)} · Lỗi ${int(readings.failed)} · Chặn an toàn ${int(readings.blocked)}`}
          />
          <StatTile
            label="AI request"
            value={int(aiRequests.total)}
            detail={`Luận giải ${int(aiRequests.byType.initial_interpretation)} · Hỏi tiếp ${int(aiRequests.byType.follow_up)} · Chưa kết thúc ${int(aiRequests.inFlight)}`}
          />
          <StatTile
            label="Tổng token"
            value={int(tokens.input + tokens.output)}
            detail={`Input ${int(tokens.input)} · Output ${int(tokens.output)} · Cached ${int(tokens.cached)}`}
          />
          <StatTile
            label="Token trung bình mỗi reading"
            value={int(tokens.avgPerCompletedReading)}
            detail="Input + output của lần luận giải thành công"
          />
          <StatTile label="Latency AI trung bình" value={ms(latencyMs.avg)} detail={`p95 ${ms(latencyMs.p95)}`} />
          <StatTile
            label="Tỉ lệ lỗi"
            value={pct(aiRequests.errorRate)}
            detail={`${int(aiRequests.failed)} lỗi / ${int(aiRequests.succeeded + aiRequests.failed)} request đã kết thúc`}
          />
          <StatTile
            label="Chi phí ước tính"
            value={usd(cost.estimatedUsd)}
            detail={hasUnpriced ? unpricedNote(cost.unpricedRequests) : "Theo bảng giá AI_PRICING_JSON"}
            warn={hasUnpriced}
          />
        </div>
      </section>

      <section aria-labelledby="admin-models-title" className="flex flex-col gap-4">
        <h2 id="admin-models-title" className="text-2xl text-text">
          Chi phí theo model
        </h2>
        <div className="overflow-x-auto rounded-2xl border border-line">
          <table className="w-full min-w-xl text-left text-sm">
            <thead className="bg-surface text-text-muted">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Model</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Request</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Token input</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Token output</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Token cached</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Chi phí ước tính</th>
              </tr>
            </thead>
            <tbody className="text-text">
              {cost.byModel.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-4 text-text-muted">
                    Chưa có AI request trong khoảng này.
                  </td>
                </tr>
              ) : (
                cost.byModel.map((row) => (
                  <tr key={row.model} className="border-t border-line">
                    <th scope="row" className="px-4 py-3 font-mono font-normal">{row.model}</th>
                    <td className="px-4 py-3 text-right tabular-nums">{int(row.requests)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{int(row.inputTokens)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{int(row.outputTokens)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{int(row.cachedTokens)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {row.estimatedUsd === null ? <span className="text-gold">chưa định giá</span> : usd(row.estimatedUsd)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <FeedbackSection feedback={feedback} />
    </div>
  );
}

/** Khối "Đánh giá luận giải" (FR-ADM-005): 👍, 👎, tỉ lệ hữu ích, và bảng theo prompt_version + model. */
function FeedbackSection({ feedback }: { feedback: FeedbackSummary }) {
  return (
    <section aria-labelledby="admin-feedback-title" className="flex flex-col gap-4">
      <h2 id="admin-feedback-title" className="text-2xl text-text">Đánh giá luận giải</h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatTile label="Hữu ích" value={int(feedback.up)} detail="Số lượt 👍" />
        <StatTile label="Chưa hữu ích" value={int(feedback.down)} detail="Số lượt 👎" />
        <StatTile label="Tỉ lệ hữu ích" value={pct(feedback.helpfulRate)} detail="👍 / (👍 + 👎), theo lựa chọn mới nhất" />
      </div>
      <div className="overflow-x-auto rounded-2xl border border-line">
        <table className="w-full min-w-xl text-left text-sm">
          <thead className="bg-surface text-text-muted">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">Prompt version</th>
              <th scope="col" className="px-4 py-3 font-medium">Model</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">Hữu ích</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">Chưa hữu ích</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">Tỉ lệ hữu ích</th>
            </tr>
          </thead>
          <tbody className="text-text">
            {feedback.byVersion.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-4 text-text-muted">
                  Chưa có đánh giá trong khoảng này.
                </td>
              </tr>
            ) : (
              feedback.byVersion.map((row) => (
                <tr key={`${row.promptVersion}|${row.model}`} className="border-t border-line">
                  <th scope="row" className="px-4 py-3 font-mono font-normal">{row.promptVersion}</th>
                  <td className="px-4 py-3 font-mono">{row.model}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{int(row.up)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{int(row.down)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{pct(row.helpfulRate)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
