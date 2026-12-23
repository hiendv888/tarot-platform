// Implements: FR-OPS-002, FR-READ-016, FR-READ-018, FR-READ-021, FR-SEC-008, FR-ANA-002
// Cấu hình server-only, validate bằng Zod. Không bao giờ đưa giá trị env vào message lỗi (R10).
import "server-only";
import { z } from "zod";
import { attemptsWithin } from "@/modules/ai/retry";

/**
 * `maxDuration` (giây) của route interpret. Next đọc giá trị này tĩnh nên route.ts ghi literal; test integration
 * đối chiếu hai giá trị.
 */
export const INTERPRET_MAX_DURATION_S = 120;
/**
 * Ngân sách cho mọi attempt gọi provider + backoff của một lần luận giải (FR-READ-021); 5 s còn lại dành cho DB
 * (claim, ai_requests, persist) để tổng không vượt `maxDuration`.
 */
export const INTERPRET_PROVIDER_BUDGET_MS = INTERPRET_MAX_DURATION_S * 1000 - 5_000;

export class ConfigError extends Error {
  constructor(public readonly missing: string[]) {
    super(`Cấu hình thiếu hoặc không hợp lệ: ${missing.join(", ")}`);
    this.name = "ConfigError";
  }
}

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== "" ? v.trim() : undefined));
const intWithDefault = (def: number) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v.trim() === "") return def;
      const n = Number(v);
      if (!Number.isInteger(n) || n <= 0) {
        ctx.addIssue({ code: "custom", message: "invalid integer" });
        return z.NEVER;
      }
      return n;
    });

/** Giá USD / 1 triệu token của một model (FR-ANA-002). `input` áp cho phần input không cache. */
export type AiModelPrice = { input: number; output: number; cached: number };

const rate = z.number().nonnegative();
const pricingTableSchema = z.record(z.string().min(1), z.object({ input: rate, output: rate, cached: rate }));

/** `AI_PRICING_JSON`: `{ "<model>": { input, output, cached } }`; trống → `{}` (mọi model "chưa định giá"). */
const pricingJson = z
  .string()
  .optional()
  .transform((v, ctx): Record<string, AiModelPrice> => {
    if (v === undefined || v.trim() === "") return {};
    let raw: unknown;
    try {
      raw = JSON.parse(v);
    } catch {
      ctx.addIssue({ code: "custom", message: "invalid json" });
      return z.NEVER;
    }
    const parsed = pricingTableSchema.safeParse(raw);
    if (!parsed.success || Array.isArray(raw)) {
      ctx.addIssue({ code: "custom", message: "invalid pricing table" });
      return z.NEVER;
    }
    return parsed.data;
  });

const envSchema = z.object({
  NODE_ENV: optionalString,
  VERCEL_ENV: optionalString,
  // Local/CI đặt DATABASE_URL; Vercel dùng biến do Supabase integration quản lý (tự cập nhật khi rotate).
  DATABASE_URL: optionalString,
  POSTGRES_PRISMA_URL: optionalString,
  DIRECT_URL: optionalString,
  POSTGRES_URL_NON_POOLING: optionalString,
  DATABASE_CA_CERT: optionalString,
  ANONYMOUS_SESSION_SECRET: z.string().min(32),
  APP_URL: optionalString,
  AI_PROVIDER: z.enum(["openai", "fake"]).optional(),
  OPENAI_API_KEY: optionalString,
  OPENAI_MODEL: optionalString,
  OPENAI_MODEL_READING: optionalString,
  OPENAI_MODEL_FOLLOWUP: optionalString,
  OPENAI_MAX_OUTPUT_TOKENS: intWithDefault(1200), // follow-up
  OPENAI_TIMEOUT_MS: intWithDefault(30000), // follow-up, mỗi attempt
  // Luận giải lần đầu (FR-READ-021, A4): output v3 dài hơn; một attempt không được vượt ngân sách của route.
  OPENAI_MAX_OUTPUT_TOKENS_READING: intWithDefault(2500),
  OPENAI_TIMEOUT_MS_READING: intWithDefault(55000).refine((n) => n <= INTERPRET_PROVIDER_BUDGET_MS, {
    message: "exceeds interpret budget",
  }),
  AI_MAX_INPUT_TOKENS: intWithDefault(4500), // INPUT 2026-12-23: grounding v2 (core + imagery + chủ đề) + đủ 5 tin history
  AI_MAX_REQUESTS_PER_USER: intWithDefault(30),
  AI_MAX_REQUESTS_PER_DAY: intWithDefault(2000),
  AI_PRICING_JSON: pricingJson,
  ADMIN_USERNAME: optionalString,
  ADMIN_PASSWORD: optionalString,
});

export type AppConfig = {
  nodeEnv: string;
  vercelEnv: string | undefined;
  isProduction: boolean;
  databaseUrl: string;
  directUrl: string;
  databaseCaCert: string | undefined;
  sessionSecret: string;
  appUrl: string | undefined;
  aiProvider: "openai" | "fake";
  openaiApiKey: string | undefined;
  openaiModel: string | undefined;
  openaiModelReading: string | undefined;
  openaiModelFollowUp: string | undefined;
  /** Trần output + timeout mỗi attempt của follow-up. */
  openaiMaxOutputTokens: number;
  openaiTimeoutMs: number;
  /** Trần output + timeout mỗi attempt của luận giải lần đầu (FR-READ-021). */
  openaiMaxOutputTokensReading: number;
  openaiTimeoutMsReading: number;
  aiMaxInputTokens: number;
  aiMaxRequestsPerUser: number;
  /** Trần lời gọi AI toàn hệ thống mỗi ngày (giờ VN), mọi user cộng lại. */
  aiMaxRequestsPerDay: number;
  /** Bảng giá theo model (khoá = `ai_requests.model`), USD / 1M token. */
  aiPricing: Record<string, AiModelPrice>;
  adminUsername: string | undefined;
  adminPassword: string | undefined;
};

type Env = Record<string, string | undefined>;

export function loadConfig(env: Env = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? "?")))];
    throw new ConfigError(names);
  }
  const e = parsed.data;
  const databaseUrl = e.DATABASE_URL ?? e.POSTGRES_PRISMA_URL;
  if (!databaseUrl) throw new ConfigError(["DATABASE_URL"]);
  const nodeEnv = e.NODE_ENV ?? "development";
  return {
    nodeEnv,
    vercelEnv: e.VERCEL_ENV,
    isProduction: nodeEnv === "production",
    databaseUrl,
    directUrl: e.DIRECT_URL ?? e.POSTGRES_URL_NON_POOLING ?? databaseUrl,
    databaseCaCert: e.DATABASE_CA_CERT,
    sessionSecret: e.ANONYMOUS_SESSION_SECRET,
    appUrl: e.APP_URL,
    aiProvider: e.AI_PROVIDER ?? (nodeEnv === "test" ? "fake" : "openai"),
    openaiApiKey: e.OPENAI_API_KEY,
    openaiModel: e.OPENAI_MODEL,
    openaiModelReading: e.OPENAI_MODEL_READING,
    openaiModelFollowUp: e.OPENAI_MODEL_FOLLOWUP,
    openaiMaxOutputTokens: e.OPENAI_MAX_OUTPUT_TOKENS,
    openaiTimeoutMs: e.OPENAI_TIMEOUT_MS,
    openaiMaxOutputTokensReading: e.OPENAI_MAX_OUTPUT_TOKENS_READING,
    openaiTimeoutMsReading: e.OPENAI_TIMEOUT_MS_READING,
    aiMaxInputTokens: e.AI_MAX_INPUT_TOKENS,
    aiMaxRequestsPerUser: e.AI_MAX_REQUESTS_PER_USER,
    aiMaxRequestsPerDay: e.AI_MAX_REQUESTS_PER_DAY,
    aiPricing: e.AI_PRICING_JSON,
    adminUsername: e.ADMIN_USERNAME,
    adminPassword: e.ADMIN_PASSWORD,
  };
}

let cached: AppConfig | undefined;

/** Config của process hiện tại. Ném ConfigError khi env bắt buộc thiếu (R7 — không chạy với mặc định). */
export function getConfig(): AppConfig {
  cached ??= loadConfig();
  return cached;
}

/** Chỉ dùng trong test: buộc đọc lại env. */
export function resetConfigCache(): void {
  cached = undefined;
}

export type AiCallKind = "interpretation" | "follow_up";

export type AiConfig =
  | {
      enabled: true;
      provider: "openai" | "fake";
      apiKey: string | undefined;
      modelFor: (kind: AiCallKind) => string;
      /** Follow-up: timeout mỗi attempt và trần output. */
      timeoutMs: number;
      maxOutputTokens: number;
      /** Luận giải lần đầu: timeout mỗi attempt, trần output, số attempt tối đa (mọi attempt + backoff vừa route). */
      readingTimeoutMs: number;
      readingMaxOutputTokens: number;
      readingMaxAttempts: number;
      maxInputTokens: number;
      maxRequestsPerUser: number;
      maxRequestsPerDay: number;
    }
  | { enabled: false; reason: "missing_api_key" | "missing_model" | "fake_in_production" };

export function aiConfig(cfg: AppConfig): AiConfig {
  const common = {
    timeoutMs: cfg.openaiTimeoutMs,
    maxOutputTokens: cfg.openaiMaxOutputTokens,
    readingTimeoutMs: cfg.openaiTimeoutMsReading,
    readingMaxOutputTokens: cfg.openaiMaxOutputTokensReading,
    readingMaxAttempts: attemptsWithin(INTERPRET_PROVIDER_BUDGET_MS, cfg.openaiTimeoutMsReading),
    maxInputTokens: cfg.aiMaxInputTokens,
    maxRequestsPerUser: cfg.aiMaxRequestsPerUser,
    maxRequestsPerDay: cfg.aiMaxRequestsPerDay,
  };
  if (cfg.aiProvider === "fake") {
    // Fake provider không bao giờ phục vụ người dùng thật trên Production.
    if (cfg.vercelEnv === "production") return { enabled: false, reason: "fake_in_production" };
    return { enabled: true, provider: "fake", apiKey: undefined, modelFor: () => "fake-tarot-model", ...common };
  }
  if (!cfg.openaiApiKey) return { enabled: false, reason: "missing_api_key" };
  const reading = cfg.openaiModelReading ?? cfg.openaiModel;
  const followUp = cfg.openaiModelFollowUp ?? cfg.openaiModel;
  if (!reading || !followUp) return { enabled: false, reason: "missing_model" };
  return {
    enabled: true,
    provider: "openai",
    apiKey: cfg.openaiApiKey,
    modelFor: (kind) => (kind === "interpretation" ? reading : followUp),
    ...common,
  };
}
