// Implements: FR-READ-018
// Chọn AIProvider theo AI_PROVIDER + aiConfig(): model theo loại lời gọi chỉ lấy từ env
// (OPENAI_MODEL_READING / OPENAI_MODEL_FOLLOWUP, fallback OPENAI_MODEL). Thiếu key/model, hoặc fake trên
// Production ⇒ AiNotConfiguredError (503 AI_NOT_CONFIGURED); reading giữ nguyên trạng thái (R7).
import { aiConfig, type AiConfig, type AppConfig } from "@/lib/config";
import { AppError } from "@/lib/http/errors";
import type { AIProvider } from "@/modules/ai/provider";
import { FakeProvider } from "@/modules/ai/providers/fake-provider";
import { OpenAIProvider } from "@/modules/ai/providers/openai-provider";

export type AiNotConfiguredReason = Extract<AiConfig, { enabled: false }>["reason"];

export class AiNotConfiguredError extends AppError {
  /** Lý do nội bộ cho log/health — không đưa vào `details` vì details được trả ra API. */
  readonly reason: AiNotConfiguredReason;

  constructor(reason: AiNotConfiguredReason) {
    super("AI_NOT_CONFIGURED");
    this.name = "AiNotConfiguredError";
    this.reason = reason;
  }
}

export type ProviderDeps = {
  /** Chỉ dùng trong test: fetch giả lập cho OpenAIProvider. */
  fetch?: typeof fetch;
};

export function getProvider(cfg: AppConfig, deps: ProviderDeps = {}): AIProvider {
  const ai = aiConfig(cfg);
  if (!ai.enabled) throw new AiNotConfiguredError(ai.reason);
  if (ai.provider === "fake") return FakeProvider.auto({ modelFor: ai.modelFor });
  if (!ai.apiKey) throw new AiNotConfiguredError("missing_api_key");
  return new OpenAIProvider({ apiKey: ai.apiKey, modelFor: ai.modelFor, fetch: deps.fetch });
}
