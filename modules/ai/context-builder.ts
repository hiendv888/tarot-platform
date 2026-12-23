// Implements: FR-READ-005, FR-READ-006, FR-READ-007, FR-READ-009, FR-READ-014, FR-READ-020
// Dựng context tất định cho provider: grounding chỉ bằng snapshot lá đã rút (R2), history ≤ 5 tin mới nhất
// đã che tên lá của reading khác (FR-READ-005) rồi cắt 600 ký tự, ngân sách token ước tính ceil(chars/3)
// trên instructions + input (gồm cả câu hỏi và bối cảnh — hai phần này không bao giờ bị cắt, FR-READ-020);
// vượt thì bỏ tin cũ nhất,
// hết history mà vẫn vượt ⇒ TokenBudgetError. Thiếu ý nghĩa lá ⇒ DeckContentMissingError. Cả hai lỗi
// xảy ra TRƯỚC lời gọi LLM (R7).
import { AppError } from "@/lib/http/errors";
import {
  buildFollowUpInput,
  FOLLOW_UP_INSTRUCTIONS,
  FOLLOW_UP_PROMPT_VERSION,
} from "@/modules/ai/prompts/follow-up.prompt";
import {
  buildInterpretationInput,
  INTERPRETATION_INSTRUCTIONS,
  INTERPRETATION_PROMPT_VERSION,
} from "@/modules/ai/prompts/interpretation.prompt";
import {
  FOLLOW_UP_JSON_SCHEMA,
  FOLLOW_UP_SCHEMA_NAME,
  INTERPRETATION_JSON_SCHEMA,
  INTERPRETATION_SCHEMA_NAME,
} from "@/modules/ai/prompts/output.schema";
import type { FollowUpCard, PromptCard, PromptMessage, ReadingTopic, SpreadKind } from "@/modules/ai/types";
import { getCatalog } from "@/modules/tarot";
import { createHistoryRedactor } from "./history-redaction";

export const HISTORY_LIMIT = 5;
export const HISTORY_MESSAGE_MAX_CHARS = 600;

export class DeckContentMissingError extends AppError {
  constructor() {
    super("DECK_CONTENT_MISSING");
    this.name = "DeckContentMissingError";
  }
}

export class TokenBudgetError extends AppError {
  constructor(
    readonly estimatedTokens: number,
    readonly maxInputTokens: number,
  ) {
    super("TOKEN_BUDGET_EXCEEDED");
    this.name = "TokenBudgetError";
  }
}

export type PromptContext = {
  instructions: string;
  input: string;
  promptVersion: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  estimatedTokens: number;
  historyUsed: number;
};

export type InterpretationContextParams = {
  question: string;
  /** Bối cảnh tuỳ chọn người dùng nhập (FR-READ-020); rỗng/null ⇒ không có khối <user_context>. */
  context?: string | null;
  topic: ReadingTopic;
  spreadType: SpreadKind;
  cards: PromptCard[];
  /** Message cũ của user ở các reading khác (caller loại reading hiện tại), thứ tự bất kỳ. */
  history: PromptMessage[];
  maxInputTokens: number;
  /** Độ dài phân tích mỗi lá theo ngân sách số lá (FR-READ-022); mặc định như v3: "4–6 câu". */
  cardLength?: string;
  /**
   * Che tên lá trong nội dung history trước khi cắt độ dài. Mặc định: thay mọi tên lá của deck 78 lá
   * không thuộc `cards` bằng "một lá bài khác" (FR-READ-005 — history đến từ reading khác).
   */
  redactHistory?: (content: string) => string;
};

export type FollowUpContextParams = {
  originalQuestion: string;
  /** Bối cảnh của reading (FR-READ-020); rỗng/null ⇒ không có khối <original_context>. */
  originalContext?: string | null;
  cards: FollowUpCard[];
  summary: string;
  overallInterpretation: string;
  /** Message thuộc reading hiện tại, thứ tự bất kỳ. */
  readingHistory: PromptMessage[];
  question: string;
  maxInputTokens: number;
};

export const estimateTokens = (chars: number): number => Math.ceil(chars / 3);

const isBlank = (s: string | undefined | null) => !s || s.trim() === "";

const identity = (s: string) => s;

/**
 * 5 tin mới nhất theo createdAt, xếp cũ → mới; nội dung qua `redact` TRƯỚC khi cắt ở 600 ký tự (theo code
 * point), để vết cắt không để lọt nửa tên lá ("The Hang…").
 */
export function selectHistory(history: PromptMessage[], redact: (content: string) => string = identity): PromptMessage[] {
  return [...history]
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .slice(-HISTORY_LIMIT)
    .map((m) => ({ ...m, content: Array.from(redact(m.content)).slice(0, HISTORY_MESSAGE_MAX_CHARS).join("") }));
}

function fitBudget(
  instructions: string,
  history: PromptMessage[],
  maxInputTokens: number,
  render: (history: PromptMessage[]) => string,
): { input: string; estimatedTokens: number; historyUsed: number } {
  let used = history;
  for (;;) {
    const input = render(used);
    const estimatedTokens = estimateTokens(instructions.length + input.length);
    if (estimatedTokens <= maxInputTokens) return { input, estimatedTokens, historyUsed: used.length };
    if (used.length === 0) throw new TokenBudgetError(estimatedTokens, maxInputTokens);
    used = used.slice(1); // bỏ tin cũ nhất trước (FR-READ-009)
  }
}

export function buildInterpretationContext(params: InterpretationContextParams): PromptContext {
  const { cards } = params;
  if (cards.length === 0 || cards.some((c) => isBlank(c.meaning) || isBlank(c.nameEn) || isBlank(c.position))) {
    throw new DeckContentMissingError();
  }
  const instructions = INTERPRETATION_INSTRUCTIONS;
  const redact = params.redactHistory ?? createHistoryRedactor(getCatalog().cards, cards);
  const fitted = fitBudget(instructions, selectHistory(params.history, redact), params.maxInputTokens, (history) =>
    buildInterpretationInput({
      question: params.question,
      context: params.context ?? null,
      topic: params.topic,
      spreadType: params.spreadType,
      cards,
      cardLength: params.cardLength ?? "4–6 câu",
      history,
    }),
  );
  return {
    instructions,
    promptVersion: INTERPRETATION_PROMPT_VERSION,
    schemaName: INTERPRETATION_SCHEMA_NAME,
    jsonSchema: INTERPRETATION_JSON_SCHEMA,
    ...fitted,
  };
}

export function buildFollowUpContext(params: FollowUpContextParams): PromptContext {
  const { cards } = params;
  if (cards.length === 0 || cards.some((c) => isBlank(c.nameEn) || isBlank(c.position))) {
    throw new DeckContentMissingError();
  }
  const instructions = FOLLOW_UP_INSTRUCTIONS;
  const fitted = fitBudget(instructions, selectHistory(params.readingHistory), params.maxInputTokens, (history) =>
    buildFollowUpInput({
      originalQuestion: params.originalQuestion,
      originalContext: params.originalContext ?? null,
      cards,
      summary: params.summary,
      overallInterpretation: params.overallInterpretation,
      history,
      question: params.question,
    }),
  );
  return {
    instructions,
    promptVersion: FOLLOW_UP_PROMPT_VERSION,
    schemaName: FOLLOW_UP_SCHEMA_NAME,
    jsonSchema: FOLLOW_UP_JSON_SCHEMA,
    ...fitted,
  };
}
