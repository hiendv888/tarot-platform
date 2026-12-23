// Implements: FR-ANA-002
import { describe, expect, it } from "vitest";
import { estimateCostUsd, summarizeCost } from "@/modules/analytics/metrics";

const usage = (inputTokens: number, outputTokens: number, cachedTokens: number) => ({ inputTokens, outputTokens, cachedTokens });

describe("cost estimate (FR-ANA-002)", () => {
  it("prices 1 000 000 uncached input tokens at input 0.1 as 0.10 USD", () => {
    expect(estimateCostUsd(usage(1_000_000, 0, 0), { input: 0.1, output: 0.4, cached: 0.025 })).toBeCloseTo(0.1, 10);
  });

  it("bills cached tokens at the cached rate and only the rest at the input rate", () => {
    // (600 000 × 1 + 400 000 × 0.25 + 500 000 × 2) / 1e6 = 0.6 + 0.1 + 1.0
    expect(estimateCostUsd(usage(1_000_000, 500_000, 400_000), { input: 1, output: 2, cached: 0.25 })).toBeCloseTo(1.7, 10);
  });

  it("never bills a negative uncached input when cached exceeds input", () => {
    expect(estimateCostUsd(usage(100, 0, 300), { input: 10, output: 0, cached: 1 })).toBeCloseTo(0.0003, 10);
  });

  it("returns null when the model has no price", () => {
    expect(estimateCostUsd(usage(1000, 1000, 0), undefined)).toBeNull();
  });

  it("sums priced models only and counts unpriced requests", () => {
    const summary = summarizeCost(
      [
        { model: "model-a", requests: 3, ...usage(2_000_000, 1_000_000, 1_000_000) },
        { model: "model-b", requests: 2, ...usage(500_000, 100_000, 0) },
      ],
      { "model-a": { input: 0.5, output: 1.5, cached: 0.1 } },
    );
    // model-a: (1 000 000 × 0.5 + 1 000 000 × 0.1 + 1 000 000 × 1.5) / 1e6 = 2.1
    expect(summary.estimatedUsd).toBeCloseTo(2.1, 10);
    expect(summary.unpricedRequests).toBe(2);
    expect(summary.byModel).toEqual([
      expect.objectContaining({ model: "model-a", requests: 3, estimatedUsd: expect.closeTo(2.1, 10) }),
      expect.objectContaining({ model: "model-b", requests: 2, estimatedUsd: null }),
    ]);
  });

  it("reports null overall cost when every model with requests is unpriced", () => {
    const summary = summarizeCost([{ model: "model-x", requests: 4, ...usage(10, 10, 0) }], {});
    expect(summary.estimatedUsd).toBeNull();
    expect(summary.unpricedRequests).toBe(4);
  });

  it("reports 0 USD when there were no AI requests", () => {
    expect(summarizeCost([], { "model-a": { input: 1, output: 1, cached: 1 } })).toEqual({
      estimatedUsd: 0,
      unpricedRequests: 0,
      byModel: [],
    });
  });

  it("does not treat Object.prototype members as prices", () => {
    const summary = summarizeCost([{ model: "toString", requests: 1, ...usage(10, 10, 0) }], {});
    expect(summary.byModel[0]?.estimatedUsd).toBeNull();
    expect(summary.unpricedRequests).toBe(1);
  });
});
