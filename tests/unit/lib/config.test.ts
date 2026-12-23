// Implements: FR-OPS-002, FR-READ-018, FR-READ-021
import { describe, expect, it } from "vitest";
import { aiConfig, ConfigError, INTERPRET_MAX_DURATION_S, INTERPRET_PROVIDER_BUDGET_MS, loadConfig } from "@/lib/config";
import { RETRY_DEFAULTS } from "@/modules/ai/retry";

const base = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  ANONYMOUS_SESSION_SECRET: "x".repeat(40),
};

describe("config", () => {
  it("throws ConfigError when the session secret is missing", () => {
    expect(() => loadConfig({ DATABASE_URL: base.DATABASE_URL })).toThrow(ConfigError);
  });

  it("throws ConfigError when the session secret is shorter than 32 chars", () => {
    expect(() => loadConfig({ ...base, ANONYMOUS_SESSION_SECRET: "short" })).toThrow(ConfigError);
  });

  it("falls back to Supabase integration variables", () => {
    const cfg = loadConfig({
      ANONYMOUS_SESSION_SECRET: base.ANONYMOUS_SESSION_SECRET,
      POSTGRES_PRISMA_URL: "postgresql://pooled",
      POSTGRES_URL_NON_POOLING: "postgresql://direct",
    });
    expect(cfg.databaseUrl).toBe("postgresql://pooled");
    expect(cfg.directUrl).toBe("postgresql://direct");
  });

  it("prefers DATABASE_URL/DIRECT_URL over integration variables", () => {
    const cfg = loadConfig({ ...base, POSTGRES_PRISMA_URL: "postgresql://pooled", DIRECT_URL: "postgresql://d" });
    expect(cfg.databaseUrl).toBe(base.DATABASE_URL);
    expect(cfg.directUrl).toBe("postgresql://d");
  });

  it("throws when no database url is present at all", () => {
    expect(() => loadConfig({ ANONYMOUS_SESSION_SECRET: base.ANONYMOUS_SESSION_SECRET })).toThrow(ConfigError);
  });

  it("applies documented defaults", () => {
    const cfg = loadConfig({ ...base, NODE_ENV: "production" });
    expect(cfg.openaiMaxOutputTokens).toBe(1200);
    expect(cfg.openaiTimeoutMs).toBe(30000);
    expect(cfg.aiMaxInputTokens).toBe(4500);
    expect(cfg.aiMaxRequestsPerUser).toBe(30);
    expect(cfg.aiMaxRequestsPerDay).toBe(2000);
    expect(cfg.aiProvider).toBe("openai");
  });

  // Review fix 2026-12-23 (FR-OPS-002): giá trị AI sai chỉ tắt AI, không còn là ConfigError cho cả app.
  it("AI_MAX_REQUESTS_PER_DAY sets the system-wide daily AI cap; non-positive or non-integer disables AI only", () => {
    expect(loadConfig({ ...base, AI_MAX_REQUESTS_PER_DAY: "150" }).aiMaxRequestsPerDay).toBe(150);
    expect(loadConfig({ ...base, AI_MAX_REQUESTS_PER_DAY: " " }).aiMaxRequestsPerDay).toBe(2000);
    for (const bad of ["0", "-5", "1.5", "abc"]) {
      const cfg = loadConfig({ ...base, NODE_ENV: "test", AI_MAX_REQUESTS_PER_DAY: bad });
      expect(cfg.invalidAiEnv, bad).toEqual(["AI_MAX_REQUESTS_PER_DAY"]);
      expect(aiConfig(cfg), bad).toEqual({ enabled: false, reason: "invalid_ai_config" });
    }
  });

  it("defaults AI_PROVIDER to fake under NODE_ENV=test", () => {
    expect(loadConfig({ ...base, NODE_ENV: "test" }).aiProvider).toBe("fake");
  });

  it("does not leak secret values in the error message", () => {
    try {
      loadConfig({ DATABASE_URL: "postgresql://user:supersecret@h/db", ANONYMOUS_SESSION_SECRET: "tiny" });
      expect.unreachable();
    } catch (e) {
      expect(String((e as Error).message)).not.toContain("supersecret");
      expect(String((e as Error).message)).not.toContain("tiny");
    }
  });
});

// Implements: FR-ANA-002 — bảng giá từng model cho chi phí ước tính trên /admin.
describe("config AI_PRICING_JSON", () => {
  const configErrorNames = (env: Record<string, string>) => {
    try {
      loadConfig({ ...base, ...env });
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigError);
      return (e as ConfigError).missing;
    }
    return expect.unreachable("expected ConfigError");
  };

  it("defaults to an empty price map when unset or blank", () => {
    expect(loadConfig(base).aiPricing).toEqual({});
    expect(loadConfig({ ...base, AI_PRICING_JSON: "  " }).aiPricing).toEqual({});
  });

  it("parses a per-model map of USD per 1M tokens", () => {
    const cfg = loadConfig({
      ...base,
      AI_PRICING_JSON: JSON.stringify({ "model-a": { input: 0.1, output: 0.4, cached: 0.025 }, "model-b": { input: 2, output: 8, cached: 0.5 } }),
    });
    expect(cfg.aiPricing).toEqual({
      "model-a": { input: 0.1, output: 0.4, cached: 0.025 },
      "model-b": { input: 2, output: 8, cached: 0.5 },
    });
  });

  it("rejects invalid JSON with a ConfigError naming AI_PRICING_JSON", () => {
    expect(configErrorNames({ AI_PRICING_JSON: "{model-a: 1" })).toEqual(["AI_PRICING_JSON"]);
  });

  it("rejects a wrong shape (array, missing rate, negative or non-numeric rate)", () => {
    expect(configErrorNames({ AI_PRICING_JSON: "[]" })).toEqual(["AI_PRICING_JSON"]);
    expect(configErrorNames({ AI_PRICING_JSON: "null" })).toEqual(["AI_PRICING_JSON"]);
    expect(configErrorNames({ AI_PRICING_JSON: JSON.stringify({ m: { input: 1, output: 1 } }) })).toEqual(["AI_PRICING_JSON"]);
    expect(configErrorNames({ AI_PRICING_JSON: JSON.stringify({ m: { input: -1, output: 1, cached: 1 } }) })).toEqual(["AI_PRICING_JSON"]);
    expect(configErrorNames({ AI_PRICING_JSON: JSON.stringify({ m: { input: "1", output: 1, cached: 1 } }) })).toEqual(["AI_PRICING_JSON"]);
  });

  it("no longer exposes the flat AI_PRICE_*_PER_1M settings", () => {
    const cfg = loadConfig({ ...base, AI_PRICE_INPUT_PER_1M: "1", AI_PRICE_OUTPUT_PER_1M: "2" }) as Record<string, unknown>;
    expect(cfg).not.toHaveProperty("aiPriceInputPer1M");
    expect(cfg).not.toHaveProperty("aiPriceOutputPer1M");
  });
});

describe("aiConfig", () => {
  it("is disabled when openai provider has no key", () => {
    const ai = aiConfig(loadConfig({ ...base, NODE_ENV: "production", OPENAI_MODEL: "m" }));
    expect(ai.enabled).toBe(false);
  });

  it("picks per-step models with OPENAI_MODEL as fallback", () => {
    const ai = aiConfig(
      loadConfig({ ...base, NODE_ENV: "production", OPENAI_API_KEY: "k", OPENAI_MODEL: "base", OPENAI_MODEL_READING: "read" }),
    );
    expect(ai.enabled).toBe(true);
    if (ai.enabled) {
      expect(ai.modelFor("interpretation")).toBe("read");
      expect(ai.modelFor("follow_up")).toBe("base");
    }
  });

  it("is disabled when no model can be resolved", () => {
    const ai = aiConfig(loadConfig({ ...base, NODE_ENV: "production", OPENAI_API_KEY: "k" }));
    expect(ai.enabled).toBe(false);
  });

  it("refuses the fake provider on Vercel production", () => {
    const ai = aiConfig(loadConfig({ ...base, NODE_ENV: "production", AI_PROVIDER: "fake", VERCEL_ENV: "production" }));
    expect(ai.enabled).toBe(false);
  });

  it("enables the fake provider outside production", () => {
    const ai = aiConfig(loadConfig({ ...base, NODE_ENV: "test" }));
    expect(ai.enabled && ai.provider).toBe("fake");
  });

  it("carries the per-user and system-wide daily caps", () => {
    const ai = aiConfig(loadConfig({ ...base, NODE_ENV: "test", AI_MAX_REQUESTS_PER_USER: "7", AI_MAX_REQUESTS_PER_DAY: "90" }));
    expect(ai.enabled).toBe(true);
    if (ai.enabled) {
      expect(ai.maxRequestsPerUser).toBe(7);
      expect(ai.maxRequestsPerDay).toBe(90);
    }
  });
});

// Implements: FR-READ-021 — trần output + thời gian chờ riêng cho luận giải lần đầu; follow-up giữ biến cũ.
describe("aiConfig: interpretation output cap and time budget", () => {
  const enabled = (env: Record<string, string> = {}) => {
    const ai = aiConfig(loadConfig({ ...base, NODE_ENV: "test", ...env }));
    if (!ai.enabled) throw new Error("expected enabled fake AI config");
    return ai;
  };
  /** Thời gian chờ tệ nhất của mọi attempt: n × timeout + backoff tối đa (base · 2^i + jitter) giữa các attempt. */
  const worstCaseMs = (attempts: number, timeoutMs: number) =>
    attempts * timeoutMs +
    Array.from({ length: attempts - 1 }, (_, i) => RETRY_DEFAULTS.baseMs * 2 ** i + RETRY_DEFAULTS.jitterMs).reduce((a, b) => a + b, 0);

  it("defaults: reading 2500 output tokens / 55 s per attempt; follow-up keeps 1200 / 30 s (A4)", () => {
    const cfg = loadConfig({ ...base, NODE_ENV: "production" });
    expect(cfg.openaiMaxOutputTokensReading).toBe(2500);
    expect(cfg.openaiTimeoutMsReading).toBe(55000);
    const ai = enabled();
    expect(ai.readingMaxOutputTokens).toBe(2500);
    expect(ai.readingTimeoutMs).toBe(55000);
    expect(ai.maxOutputTokens).toBe(1200);
    expect(ai.timeoutMs).toBe(30000);
  });

  it("allows 2 interpretation attempts at 55 s, and every attempt plus backoff fits the interpret route maxDuration", () => {
    expect(enabled().readingMaxAttempts).toBe(2);
    expect(INTERPRET_PROVIDER_BUDGET_MS).toBeLessThan(INTERPRET_MAX_DURATION_S * 1000);
    for (const timeout of [1000, 20000, 30000, 37000, 40000, 55000, 57000, 80000, INTERPRET_PROVIDER_BUDGET_MS]) {
      const ai = enabled({ OPENAI_TIMEOUT_MS_READING: String(timeout) });
      expect(ai.readingMaxAttempts, `timeout ${timeout}`).toBeGreaterThanOrEqual(1);
      expect(ai.readingMaxAttempts, `timeout ${timeout}`).toBeLessThanOrEqual(RETRY_DEFAULTS.maxAttempts);
      expect(worstCaseMs(ai.readingMaxAttempts, timeout), `timeout ${timeout}`).toBeLessThanOrEqual(INTERPRET_PROVIDER_BUDGET_MS);
      // Thêm một attempt nữa thì vượt ngân sách (hoặc đã chạm trần 3 attempt): không bỏ phí thời gian cho phép.
      if (ai.readingMaxAttempts < RETRY_DEFAULTS.maxAttempts) {
        expect(worstCaseMs(ai.readingMaxAttempts + 1, timeout), `timeout ${timeout}`).toBeGreaterThan(INTERPRET_PROVIDER_BUDGET_MS);
      }
    }
    expect(enabled({ OPENAI_TIMEOUT_MS_READING: "30000" }).readingMaxAttempts).toBe(3);
  });

  it("reads the interpretation overrides from env", () => {
    const ai = enabled({ OPENAI_MAX_OUTPUT_TOKENS_READING: "3000", OPENAI_TIMEOUT_MS_READING: "45000" });
    expect(ai.readingMaxOutputTokens).toBe(3000);
    expect(ai.readingTimeoutMs).toBe(45000);
  });

  // Review fix 2026-12-23 (FR-OPS-002, R7): timeout vượt ngân sách route hay giá trị không hợp lệ ⇒ AI tắt (503
  // AI_NOT_CONFIGURED ở route AI), session/lịch sử/xoá dữ liệu vẫn chạy.
  it("a reading timeout that alone would exceed the route budget, or a non-positive value, disables AI (invalid_ai_config)", () => {
    for (const bad of [String(INTERPRET_PROVIDER_BUDGET_MS + 1), "200000", "0", "-1", "abc"]) {
      const cfg = loadConfig({ ...base, NODE_ENV: "test", OPENAI_TIMEOUT_MS_READING: bad });
      expect(cfg.invalidAiEnv, bad).toEqual(["OPENAI_TIMEOUT_MS_READING"]);
      expect(aiConfig(cfg), bad).toEqual({ enabled: false, reason: "invalid_ai_config" });
    }
    const cfg = loadConfig({ ...base, NODE_ENV: "test", OPENAI_MAX_OUTPUT_TOKENS_READING: "0" });
    expect(cfg.invalidAiEnv).toEqual(["OPENAI_MAX_OUTPUT_TOKENS_READING"]);
    expect(aiConfig(cfg)).toEqual({ enabled: false, reason: "invalid_ai_config" });
  });
});

// Implements: FR-OPS-002 — review fix 2026-12-23: biến env riêng của AI sai không được làm hỏng cả app.
describe("config: invalid AI-only env disables AI instead of throwing", () => {
  const AI_ONLY_BAD: Record<string, string> = {
    AI_PROVIDER: "anthropic",
    OPENAI_MAX_OUTPUT_TOKENS: "many",
    OPENAI_TIMEOUT_MS: "-30",
    OPENAI_MAX_OUTPUT_TOKENS_READING: "2500.5",
    OPENAI_TIMEOUT_MS_READING: "200000",
    AI_MAX_INPUT_TOKENS: "0",
    AI_MAX_REQUESTS_PER_USER: "lots",
    AI_MAX_REQUESTS_PER_DAY: "-1",
  };

  it.each(Object.entries(AI_ONLY_BAD))("%s=%s: loadConfig succeeds, aiConfig is disabled with invalid_ai_config", (key, bad) => {
    const env = { ...base, NODE_ENV: "production", OPENAI_API_KEY: "k", OPENAI_MODEL: "m", [key]: bad };
    const cfg = loadConfig(env);
    expect(cfg.invalidAiEnv).toEqual([key]);
    expect(cfg.sessionSecret).toBe(base.ANONYMOUS_SESSION_SECRET);
    expect(cfg.databaseUrl).toBe(base.DATABASE_URL);
    expect(aiConfig(cfg)).toEqual({ enabled: false, reason: "invalid_ai_config" });
  });

  it("disables the fake provider too (fail closed even outside production)", () => {
    const cfg = loadConfig({ ...base, NODE_ENV: "test", AI_PROVIDER: "fake", OPENAI_TIMEOUT_MS_READING: "200000" });
    expect(aiConfig(cfg)).toEqual({ enabled: false, reason: "invalid_ai_config" });
  });

  it("lists every invalid AI variable by name and never carries the raw values", () => {
    const cfg = loadConfig({
      ...base,
      OPENAI_TIMEOUT_MS_READING: "999999-bad-timeout",
      OPENAI_MAX_OUTPUT_TOKENS_READING: "bad-output-cap",
    });
    expect([...cfg.invalidAiEnv].sort()).toEqual(["OPENAI_MAX_OUTPUT_TOKENS_READING", "OPENAI_TIMEOUT_MS_READING"]);
    const dumped = JSON.stringify(cfg);
    expect(dumped).not.toContain("999999-bad-timeout");
    expect(dumped).not.toContain("bad-output-cap");
  });

  it("a valid configuration has no invalid AI variables", () => {
    expect(loadConfig({ ...base, NODE_ENV: "test" }).invalidAiEnv).toEqual([]);
  });

  it("core variables still fail closed: a missing session secret is a ConfigError naming only the core variable", () => {
    try {
      loadConfig({ DATABASE_URL: base.DATABASE_URL, OPENAI_TIMEOUT_MS_READING: "200000" });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigError);
      expect((e as ConfigError).missing).toEqual(["ANONYMOUS_SESSION_SECRET"]);
    }
  });
});
