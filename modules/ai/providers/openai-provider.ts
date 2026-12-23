// Implements: FR-READ-018, FR-READ-010
// Adapter OpenAI Responses API + Structured Outputs. File DUY NHẤT được import `openai` (boundary scan R2/R8).
// Không log prompt/response; lỗi SDK được chuẩn hoá thành ProviderError chỉ mang mã (R5, R10).
import OpenAI, {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  AuthenticationError,
  InternalServerError,
  PermissionDeniedError,
  RateLimitError,
} from "openai";
import type { Response as OpenAIResponse } from "openai/resources/responses/responses";
import type { AiCallKind } from "@/lib/config";
import {
  ProviderError,
  type AIProvider,
  type ProviderErrorCode,
  type ProviderRequest,
  type ProviderResult,
} from "@/modules/ai/provider";

export type OpenAIProviderOptions = {
  apiKey: string;
  modelFor: (kind: AiCallKind) => string;
  /** Chỉ dùng trong test: fetch giả lập trả HTTP response dựng sẵn. */
  fetch?: typeof fetch;
  now?: () => number;
};

export class OpenAIProvider implements AIProvider {
  readonly name = "openai" as const;
  private readonly client: OpenAI;
  private readonly now: () => number;

  constructor(private readonly options: OpenAIProviderOptions) {
    // Retry do withRetry quản lý (đếm attempt, ghi ai_requests) — SDK không tự retry.
    this.client = new OpenAI({ apiKey: options.apiKey, maxRetries: 0, fetch: options.fetch });
    this.now = options.now ?? (() => performance.now());
  }

  modelFor(kind: AiCallKind): string {
    return this.options.modelFor(kind);
  }

  interpret(req: ProviderRequest): Promise<ProviderResult> {
    return this.call(this.modelFor("interpretation"), req);
  }

  followUp(req: ProviderRequest): Promise<ProviderResult> {
    return this.call(this.modelFor("follow_up"), req);
  }

  private async call(model: string, req: ProviderRequest): Promise<ProviderResult> {
    const started = this.now();
    const elapsed = () => Math.max(0, Math.round(this.now() - started));
    let response: OpenAIResponse;
    try {
      response = await this.client.responses.create(
        {
          model,
          instructions: req.instructions,
          input: req.input,
          text: { format: { type: "json_schema", name: req.schemaName, schema: req.jsonSchema, strict: true } },
          max_output_tokens: req.maxOutputTokens,
          store: false,
        },
        { timeout: req.timeoutMs, maxRetries: 0 },
      );
    } catch (error) {
      throw mapSdkError(error, model, elapsed());
    }

    const latencyMs = elapsed();
    const fail = (code: ProviderErrorCode) => new ProviderError(code, { model, latencyMs });
    // Không bao giờ trả nội dung cắt cụt như bản hoàn chỉnh (R7).
    if (response.status === "incomplete") throw fail("AI_INCOMPLETE");
    if (response.status === "failed" || response.status === "cancelled") throw fail("AI_UNAVAILABLE");
    if (response.status !== undefined && response.status !== "completed") throw fail("AI_INCOMPLETE");
    if (hasRefusal(response)) throw fail("AI_REFUSED");

    return {
      text: response.output_text ?? "",
      model,
      usage: {
        input: response.usage?.input_tokens ?? 0,
        output: response.usage?.output_tokens ?? 0,
        cached: response.usage?.input_tokens_details?.cached_tokens ?? 0,
      },
      latencyMs,
    };
  }
}

function hasRefusal(response: OpenAIResponse): boolean {
  return response.output.some(
    (item) => item.type === "message" && item.content.some((part) => part.type === "refusal"),
  );
}

function mapSdkError(error: unknown, model: string, latencyMs: number): ProviderError {
  const make = (code: ProviderErrorCode, status?: number, retryable?: boolean) =>
    new ProviderError(code, { model, latencyMs, status, retryable });

  if (error instanceof APIConnectionTimeoutError) return make("AI_TIMEOUT");
  if (error instanceof APIConnectionError) return make("AI_UNAVAILABLE");
  // 429 do hết hạn mức tài khoản không tự hết khi thử lại.
  if (error instanceof RateLimitError) return make("AI_RATE_LIMITED", 429, error.code !== "insufficient_quota");
  if (error instanceof AuthenticationError || error instanceof PermissionDeniedError) {
    return make("AI_AUTH_ERROR", error.status);
  }
  if (error instanceof InternalServerError) return make("AI_UNAVAILABLE", error.status);
  if (error instanceof APIError) {
    const status = error.status;
    if (status === undefined) return make("AI_UNAVAILABLE", undefined, false);
    if (status === 408) return make("AI_TIMEOUT", status);
    if (status === 409 || status >= 500) return make("AI_UNAVAILABLE", status);
    return make("AI_BAD_REQUEST", status);
  }
  // Lỗi không thuộc SDK (bug cục bộ): không thử lại, không lộ chi tiết.
  return make("AI_UNAVAILABLE", undefined, false);
}
