// Implements: FR-ADM-002, FR-ADM-003, FR-ADM-005, FR-ANA-002
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MetricsDashboard, RangeSwitch } from "@/components/admin/metrics-dashboard";
import type { AdminMetrics } from "@/modules/analytics/metrics";

const textOf = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

const sample: AdminMetrics = {
  range: "7d",
  readings: { total: 12, completed: 9, failed: 2, blocked: 1 },
  aiRequests: { total: 5, succeeded: 3, failed: 1, inFlight: 1, errorRate: 0.25, byType: { initial_interpretation: 4, follow_up: 1 } },
  tokens: { input: 12_345, output: 6_789, cached: 1_000, avgPerCompletedReading: 2_500.4 },
  latencyMs: { avg: 1_234.5, p95: 3_850 },
  cost: {
    estimatedUsd: 0.1234,
    unpricedRequests: 2,
    byModel: [
      { model: "model-priced", requests: 2, inputTokens: 10_000, outputTokens: 5_000, cachedTokens: 1_000, estimatedUsd: 0.1234 },
      { model: "model-unpriced", requests: 2, inputTokens: 2_345, outputTokens: 1_789, cachedTokens: 0, estimatedUsd: null },
    ],
  },
  feedback: {
    up: 7,
    down: 3,
    helpfulRate: 0.7,
    byVersion: [
      { promptVersion: "interpretation-v2", model: "model-priced", up: 5, down: 1, helpfulRate: 5 / 6 },
      { promptVersion: "interpretation-v3", model: "model-next", up: 2, down: 2, helpfulRate: 0.5 },
    ],
  },
};

const empty: AdminMetrics = {
  range: "24h",
  readings: { total: 0, completed: 0, failed: 0, blocked: 0 },
  aiRequests: { total: 0, succeeded: 0, failed: 0, inFlight: 0, errorRate: null, byType: { initial_interpretation: 0, follow_up: 0 } },
  tokens: { input: 0, output: 0, cached: 0, avgPerCompletedReading: null },
  latencyMs: { avg: null, p95: null },
  cost: { estimatedUsd: 0, unpricedRequests: 0, byModel: [] },
  feedback: { up: 0, down: 0, helpfulRate: null, byVersion: [] },
};

describe("admin dashboard view (FR-ADM-002, FR-ANA-002)", () => {
  const html = renderToStaticMarkup(<MetricsDashboard metrics={sample} />);
  const text = textOf(html);

  it("shows every required metric tile with Vietnamese labels", () => {
    for (const label of [
      "Tổng reading",
      "AI request",
      "Tổng token",
      "Token trung bình mỗi reading",
      "Latency AI",
      "Tỉ lệ lỗi",
      "Chi phí ước tính",
    ]) {
      expect(text).toContain(label);
    }
  });

  it("formats counts, latency, error rate and cost", () => {
    expect(text).toContain("12");
    expect(text).toMatch(/25\s?%/);
    expect(text).toContain("1.235 ms");
    expect(text).toContain("3.850 ms");
    expect(text).toContain("2.500");
    expect(text).toContain("0,1234 USD");
  });

  it("shows AI requests still in flight (STARTED) apart from finished ones; error rate is over finished requests only", () => {
    expect(text).toContain("Chưa kết thúc 1");
    expect(text).toContain("1 lỗi / 4 request đã kết thúc");
  });

  it("flags unpriced requests next to the cost so it never silently under-reports", () => {
    expect(text).toContain("chưa định giá 2 request");
  });

  it("lists cost by model, marking models without a price", () => {
    expect(html).toContain("<table");
    expect(text).toContain("model-priced");
    expect(text).toContain("model-unpriced");
    expect(text).toMatch(/model-unpriced.*chưa định giá/);
  });

  it("shows a dash instead of a number when there is no data", () => {
    const emptyText = textOf(renderToStaticMarkup(<MetricsDashboard metrics={empty} />));
    expect(emptyText).toContain("—");
    expect(emptyText).not.toContain("NaN");
    expect(emptyText).not.toContain("chưa định giá");
  });
});

describe("admin dashboard feedback block (FR-ADM-005)", () => {
  const html = renderToStaticMarkup(<MetricsDashboard metrics={sample} />);
  const text = textOf(html);

  it("has an 'Đánh giá luận giải' section with 👍, 👎 and the helpful rate for the range", () => {
    expect(html).toMatch(/<h2[^>]*>Đánh giá luận giải<\/h2>/);
    expect(text).toContain("Hữu ích 7");
    expect(text).toContain("Chưa hữu ích 3");
    expect(text).toMatch(/Tỉ lệ hữu ích 70\s?%/);
  });

  it("breaks feedback down by prompt version and model in a table", () => {
    const section = html.slice(html.indexOf("Đánh giá luận giải"));
    expect(section).toContain("<table");
    expect(section).toMatch(/<th[^>]*scope="col"[^>]*>Prompt version<\/th>/);
    expect(textOf(section)).toMatch(/interpretation-v2 model-priced 5 1 83,3\s?%/);
    expect(textOf(section)).toMatch(/interpretation-v3 model-next 2 2 50\s?%/);
  });

  it("shows an empty state and a dash for the rate when there is no feedback", () => {
    const emptyText = textOf(renderToStaticMarkup(<MetricsDashboard metrics={empty} />));
    expect(emptyText).toContain("Chưa có đánh giá trong khoảng này.");
    expect(emptyText).toMatch(/Tỉ lệ hữu ích —/);
  });
});

describe("admin dashboard range switch", () => {
  it("links to the three ranges and marks the active one", () => {
    const html = renderToStaticMarkup(<RangeSwitch active="7d" />);
    expect(html).toContain('href="/admin?range=24h"');
    expect(html).toContain('href="/admin?range=7d"');
    expect(html).toContain('href="/admin?range=30d"');
    expect(html).toMatch(/<a[^>]*aria-current="page"[^>]*href="\/admin\?range=7d"|<a[^>]*href="\/admin\?range=7d"[^>]*aria-current="page"/);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  });
});

describe("admin page module (FR-ADM-003)", () => {
  it("is noindex and titled Quản trị", async () => {
    const mod = await import("@/app/admin/page");
    expect(mod.metadata.title).toBe("Quản trị");
    expect(mod.metadata.robots).toMatchObject({ index: false, follow: false });
  });
});
