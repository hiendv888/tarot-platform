// Implements: FR-READ-018, FR-READ-010
// Interface duy nhất domain dùng để gọi LLM (R8). Chỉ providers/openai-provider.ts được import `openai`.
import type { AiCallKind } from "@/lib/config";

export type ProviderRequest = {
  /** System prompt tĩnh có version — không bao giờ chứa câu hỏi/history của user (R11). */
  instructions: string;
  /** Khối dữ liệu: reading, history, câu hỏi — đã escape, nằm trong thẻ XML. */
  input: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  maxOutputTokens: number;
  /** Timeout tường minh cho một attempt (OPENAI_TIMEOUT_MS). */
  timeoutMs: number;
};

export type ProviderUsage = { input: number; output: number; cached: number };

export type ProviderResult = {
  text: string;
  /** Model đã yêu cầu (từ env theo loại lời gọi) — lưu trên reading và ai_requests. */
  model: string;
  usage: ProviderUsage;
  latencyMs: number;
};

export interface AIProvider {
  readonly name: "openai" | "fake";
  modelFor(kind: AiCallKind): string;
  interpret(req: ProviderRequest): Promise<ProviderResult>;
  followUp(req: ProviderRequest): Promise<ProviderResult>;
}

export const PROVIDER_ERROR_CODES = [
  "AI_TIMEOUT",
  "AI_RATE_LIMITED",
  "AI_UNAVAILABLE",
  "AI_AUTH_ERROR",
  "AI_BAD_REQUEST",
  "AI_REFUSED",
  "AI_INCOMPLETE",
] as const;

export type ProviderErrorCode = (typeof PROVIDER_ERROR_CODES)[number];

/** Timeout/429/5xx/mạng thử lại được; 400/401/403/refusal/incomplete thì dừng (FR-READ-010, DESIGN §5). */
const DEFAULT_RETRYABLE: Record<ProviderErrorCode, boolean> = {
  AI_TIMEOUT: true,
  AI_RATE_LIMITED: true,
  AI_UNAVAILABLE: true,
  AI_AUTH_ERROR: false,
  AI_BAD_REQUEST: false,
  AI_REFUSED: false,
  AI_INCOMPLETE: false,
};

export type ProviderErrorOptions = {
  retryable?: boolean;
  /** HTTP status từ provider nếu có. */
  status?: number;
  model?: string;
  latencyMs?: number;
};

/**
 * Lỗi đã chuẩn hoá của provider. Message chỉ chứa mã — không mang message/body của SDK
 * (có thể chứa một phần API key hoặc nội dung request, R5/R10).
 */
export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly retryable: boolean;
  readonly status?: number;
  readonly model?: string;
  readonly latencyMs?: number;

  constructor(code: ProviderErrorCode, options: ProviderErrorOptions = {}) {
    super(`AI provider error: ${code}`);
    this.name = "ProviderError";
    this.code = code;
    this.retryable = options.retryable ?? DEFAULT_RETRYABLE[code];
    this.status = options.status;
    this.model = options.model;
    this.latencyMs = options.latencyMs;
  }
}

export const isProviderError = (e: unknown): e is ProviderError => e instanceof ProviderError;
