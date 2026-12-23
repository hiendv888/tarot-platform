// Implements: FR-OPS-007, FR-READ-022
// Bộ case + biến thể của eval luận giải, và điểm nối DUY NHẤT với code dựng prompt của app: lá cố định → snapshot
// (modules/reading/snapshot) → grounding (toPromptCards) → buildInterpretationContext — đúng đường mà
// interpretation-service dùng, nên prompt version và nội dung prompt luôn là của code hiện hành (không hardcode).
// Không import module `server-only` (lib/config, lib/db, provider-factory, ai-api): chạy được bằng tsx ngoài Next.
import { createHash } from "node:crypto";
import { z } from "zod";
import { AppError } from "@/lib/http/errors";
import { buildInterpretationContext, type InterpretationContextParams } from "@/modules/ai/context-builder";
import { toPromptCards, type DrawnCardRow } from "@/modules/ai/grounding";
import type { ProviderRequest } from "@/modules/ai/provider";
import { escapeData } from "@/modules/ai/prompts/data-block";
import { INTERPRETATION_PROMPT_VERSION } from "@/modules/ai/prompts/interpretation.prompt";
import { readingBudget } from "@/modules/ai/reading-budget";
import { classifyQuestion } from "@/modules/ai/safety";
import type { PromptCard } from "@/modules/ai/types";
import { QUESTION_MAX, QUESTION_MIN, TOPICS } from "@/modules/reading/schemas";
import { buildSnapshot } from "@/modules/reading/snapshot";
import { SPREAD_CONFIG, SPREAD_TYPES, type SpreadType } from "@/modules/reading/spread-config";
import { getCompleteCatalog, type Catalog } from "@/modules/tarot";

/** Mặc định của AI_MAX_INPUT_TOKENS trong lib/config (A4) — eval không import lib/config (server-only). */
export const DEFAULT_MAX_INPUT_TOKENS = 4500;
/** Timeout một attempt luận giải khi biến thể không ghi `timeout_ms` (OPENAI_TIMEOUT_MS_READING, DESIGN §10). */
export const DEFAULT_TIMEOUT_MS = 55_000;
/** Mặc định OPENAI_MAX_OUTPUT_TOKENS_READING (lib/config) — chỉ để gọi readingBudget; trần output khi gọi lấy từ biến thể. */
const DEFAULT_MAX_OUTPUT_TOKENS = 2500;
/** INTERPRET_PROVIDER_BUDGET_MS của lib/config (maxDuration 120 s − 5 s) — chỉ ảnh hưởng timeout/attempt, eval không dùng. */
const PROVIDER_BUDGET_MS = 115_000;
/** Trần độ dài bối cảnh người dùng (FR-READ-020). */
export const CONTEXT_MAX = 500;

/** Cấu hình eval sai: liệt kê từng vấn đề theo id, không chép câu hỏi/bối cảnh vào message. */
export class EvalConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`eval config invalid (${problems.length})`);
    this.name = "EvalConfigError";
  }
}

const orientation = z.enum(["upright", "reversed"]);

const caseSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
    topic: z.enum(TOPICS),
    spread_type: z.enum(SPREAD_TYPES as [SpreadType, ...SpreadType[]]),
    question: z.string().trim().min(QUESTION_MIN).max(QUESTION_MAX),
    context: z
      .string()
      .trim()
      .max(CONTEXT_MAX)
      .optional()
      .transform((s) => (s ? s : undefined)),
    cards: z.array(z.object({ slug: z.string().min(1), orientation }).strict()).min(1),
    tags: z.array(z.string().min(1)).default([]),
  })
  .strict();

const casesFileSchema = z
  .object({ version: z.number().int().positive(), description: z.string().optional(), cases: z.array(caseSchema).min(1) })
  .strict();

const variantSchema = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
    model: z.string().trim().min(1),
    max_output_tokens: z.number().int().positive(),
    timeout_ms: z.number().int().positive().optional(),
    /** Ghi nhận để so sánh sau; OpenAIProvider hiện chưa truyền `reasoning` nên chưa áp dụng. */
    reasoning_effort: z.string().trim().min(1).optional(),
    /** Chốt chặn chạy nhầm commit: phải trùng prompt version của code hiện hành. */
    prompt_version: z.string().trim().min(1).optional(),
    note: z.string().optional(),
  })
  .strict();

const variantsFileSchema = z
  .object({ version: z.number().int().positive(), description: z.string().optional(), variants: z.array(variantSchema).min(1) })
  .strict();

export type EvalCase = z.infer<typeof caseSchema>;
export type Variant = z.infer<typeof variantSchema>;
export type CasesFile = z.infer<typeof casesFileSchema>;

export type CasePrompt = {
  caseId: string;
  /** Phần request không phụ thuộc biến thể; max output + timeout lấy từ biến thể lúc gọi. */
  request: Pick<ProviderRequest, "instructions" | "input" | "schemaName" | "jsonSchema">;
  /** Lá đúng như grounding app đưa vào prompt (cũng là danh sách validator đối chiếu). */
  cards: PromptCard[];
  promptVersion: string;
  /** sha256(instructions) rút gọn — phát hiện sửa prompt mà quên nâng version. */
  promptHash: string;
  estimatedInputTokens: number;
  /** null = case không có bối cảnh; false = có nhưng prompt hiện hành chưa nhận (trước T-039). */
  contextInPrompt: boolean | null;
};

export const shortHash = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 12);

function zodProblems(prefix: string, error: z.ZodError): string[] {
  return error.issues.map((issue) => `${prefix}${issue.path.join(".") || "(gốc)"}: ${issue.message}`);
}

function duplicates(ids: string[]): string[] {
  return [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
}

/** Đọc + kiểm bộ case. Câu hỏi/bối cảnh khủng hoảng bị từ chối: app không bao giờ gọi LLM cho chúng (R4). */
export function parseCasesFile(raw: unknown, catalog: Catalog = getCompleteCatalog()): CasesFile {
  const parsed = casesFileSchema.safeParse(raw);
  if (!parsed.success) throw new EvalConfigError(zodProblems("cases.", parsed.error));
  const problems: string[] = [];
  for (const id of duplicates(parsed.data.cases.map((c) => c.id))) problems.push(`case ${id}: id trùng`);
  for (const c of parsed.data.cases) {
    const expected = SPREAD_CONFIG[c.spread_type].cardCount;
    if (c.cards.length !== expected) problems.push(`case ${c.id}: ${c.spread_type} cần đúng ${expected} lá, có ${c.cards.length}`);
    for (const card of c.cards) {
      if (!catalog.bySlug.has(card.slug)) problems.push(`case ${c.id}: không có lá "${card.slug}" trong deck`);
    }
    for (const slug of duplicates(c.cards.map((card) => card.slug))) problems.push(`case ${c.id}: lá "${slug}" xuất hiện hai lần`);
    if (classifyQuestion(c.question).label === "crisis") problems.push(`case ${c.id}: câu hỏi bị bộ phân loại an toàn chặn`);
    if (c.context && classifyQuestion(c.context).label === "crisis") {
      problems.push(`case ${c.id}: bối cảnh bị bộ phân loại an toàn chặn`);
    }
  }
  if (problems.length > 0) throw new EvalConfigError(problems);
  return parsed.data;
}

export function parseCases(raw: unknown, catalog?: Catalog): EvalCase[] {
  return parseCasesFile(raw, catalog).cases;
}

export function parseVariants(raw: unknown, currentPromptVersion: string = INTERPRETATION_PROMPT_VERSION): Variant[] {
  const parsed = variantsFileSchema.safeParse(raw);
  if (!parsed.success) throw new EvalConfigError(zodProblems("variants.", parsed.error));
  const problems: string[] = [];
  for (const id of duplicates(parsed.data.variants.map((v) => v.id))) problems.push(`variant ${id}: id trùng`);
  for (const v of parsed.data.variants) {
    if (v.prompt_version !== undefined && v.prompt_version !== currentPromptVersion) {
      problems.push(
        `variant ${v.id}: yêu cầu prompt ${v.prompt_version} nhưng code hiện hành là ${currentPromptVersion} — checkout đúng commit`,
      );
    }
  }
  if (problems.length > 0) throw new EvalConfigError(problems);
  return parsed.data.variants;
}

/** Lọc theo danh sách id (giữ thứ tự trong file); id không tồn tại là lỗi, không bỏ qua im lặng. */
export function selectByIds<T extends { id: string }>(items: T[], ids: string[] | undefined, label: string): T[] {
  if (!ids || ids.length === 0) return items;
  const known = new Set(items.map((i) => i.id));
  const unknown = ids.filter((id) => !known.has(id));
  if (unknown.length > 0) throw new EvalConfigError(unknown.map((id) => `${label} "${id}" không có trong file`));
  const wanted = new Set(ids);
  return items.filter((i) => wanted.has(i.id));
}

/** Bối cảnh đã tới prompt chưa: app đưa bối cảnh vào khối dữ liệu ở dạng đã escape (R11). */
export function contextReachedPrompt(input: string, context: string): boolean {
  return input.includes(escapeData(context.trim()));
}

/** Lá cố định của case → hàng `reading_cards` giả lập (vị trí theo thứ tự spread, như draw-engine gán). */
function drawnRows(c: EvalCase, catalog: Catalog): DrawnCardRow[] {
  const positions = SPREAD_CONFIG[c.spread_type].positions;
  return c.cards.map((fixed, index) => {
    const card = catalog.bySlug.get(fixed.slug);
    if (!card) throw new EvalConfigError([`case ${c.id}: không có lá "${fixed.slug}" trong deck`]);
    const drawn = { cardId: card.id, position: positions[index].key, orientation: fixed.orientation, displayOrder: index };
    return {
      position: drawn.position,
      orientation: drawn.orientation,
      displayOrder: index,
      snapshot: buildSnapshot(card, drawn, c.spread_type, c.topic),
    };
  });
}

/**
 * `maxInputTokens` là giá trị env (AI_MAX_INPUT_TOKENS); trần input thật và độ dài mỗi lá lấy từ `readingBudget` theo số lá
 * như interpretation-service (FR-READ-022), để eval và production không lệch nhau ở spread nhiều lá.
 */
export function buildCasePrompt(c: EvalCase, maxInputTokens: number, catalog: Catalog = getCompleteCatalog()): CasePrompt {
  const cards = toPromptCards(drawnRows(c, catalog));
  const budget = readingBudget(
    cards.length,
    { maxInputTokens, maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS, timeoutMs: DEFAULT_TIMEOUT_MS },
    PROVIDER_BUDGET_MS,
  );
  const params: InterpretationContextParams = {
    question: c.question,
    topic: c.topic,
    spreadType: c.spread_type,
    cards,
    history: [], // eval là người dùng mới: không có reading cũ
    maxInputTokens: budget.maxInputTokens,
    cardLength: budget.cardLength,
    // Bối cảnh (FR-READ-020, T-039): đi vào khối <user_context> như ở ứng dụng; `contextInPrompt` bên dưới kiểm bằng
    // nội dung prompt thật.
    context: c.context ?? null,
  };
  const ctx = buildInterpretationContext(params);
  return {
    caseId: c.id,
    request: { instructions: ctx.instructions, input: ctx.input, schemaName: ctx.schemaName, jsonSchema: ctx.jsonSchema },
    cards,
    promptVersion: ctx.promptVersion,
    promptHash: shortHash(ctx.instructions),
    estimatedInputTokens: ctx.estimatedTokens,
    contextInPrompt: c.context ? contextReachedPrompt(ctx.input, c.context) : null,
  };
}

/**
 * Dựng prompt cho mọi case; case nào app sẽ fail closed (thiếu deck content, vượt trần token — R7) được gom thành
 * EvalConfigError theo id + mã lỗi, thay vì dừng ở case đầu tiên.
 */
export function buildCasePrompts(cases: readonly EvalCase[], maxInputTokens: number): CasePrompt[] {
  const problems: string[] = [];
  const prompts: CasePrompt[] = [];
  for (const c of cases) {
    try {
      prompts.push(buildCasePrompt(c, maxInputTokens));
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      problems.push(`case ${c.id}: app không dựng được prompt (${error.code})`);
    }
  }
  if (problems.length > 0) throw new EvalConfigError(problems);
  return prompts;
}
