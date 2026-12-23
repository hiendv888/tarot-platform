// Implements: FR-READ-005, FR-READ-006, FR-READ-007, FR-READ-008, FR-READ-009, FR-READ-010, FR-READ-017, FR-READ-020, FR-READ-021, FR-READ-022, FR-READ-023, FR-DECK-009, FR-DECK-014
// Golden interpretation: tests/golden/interpretation/<case>/{input,llm-response,expected,meta}.json.
// Runner ghép các mảnh công khai của READ: context builder → FakeProvider (phát lại llm-response cho mỗi
// attempt) → output validator, bọc trong withRetry với số attempt luận giải của cấu hình mặc định
// (`readingMaxAttempts`, sao cho mọi attempt + backoff vừa maxDuration của route — FR-READ-021). Không gọi LLM thật.
// expected.json viết từ FR, không chép từ output của code. `{{TAROT_CANARY}}` trong llm-response được thay
// bằng canary hiện hành (giả lập model làm lộ system prompt).
import { INTERPRET_PROVIDER_BUDGET_MS } from "@/lib/config";
import { readingBudget } from "@/modules/ai/reading-budget";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { aiConfig, loadConfig } from "@/lib/config";
import { AppError } from "@/lib/http/errors";
import { buildInterpretationContext, type PromptContext } from "@/modules/ai/context-builder";
import { InvalidOutputError, validateInterpretation } from "@/modules/ai/output-validator";
import { isProviderError } from "@/modules/ai/provider";
import { escapeData } from "@/modules/ai/prompts/data-block";
import { INTERPRETATION_PROMPT_VERSION } from "@/modules/ai/prompts/interpretation.prompt";
import { TAROT_CANARY } from "@/modules/ai/prompts/system.prompt";
import { FakeProvider } from "@/modules/ai/providers/fake-provider";
import { withRetry } from "@/modules/ai/retry";
import type { PromptCard, PromptMessage, ReadingTopic, SpreadKind } from "@/modules/ai/types";

type InputJson = {
  question: string;
  /** Bối cảnh tuỳ chọn người dùng nhập (FR-READ-020). */
  context?: string | null;
  topic: ReadingTopic;
  spread_type: SpreadKind;
  locale: "vi";
  max_input_tokens?: number;
  cards: {
    name_en: string;
    name_vi: string;
    position: string;
    position_label: string;
    orientation: "upright" | "reversed";
    keywords: string[];
    meaning: string;
    imagery?: string | null;
    topic_meaning?: string | null;
  }[];
  history: { role: "user" | "assistant"; content: string; created_at: string }[];
};

type ExpectedJson = {
  status: "COMPLETED" | "FAILED";
  error_code: string | null;
  /** Lý do InvalidOutputError của attempt cuối (vd. "foreign_card"), khi error_code là INVALID_OUTPUT. */
  invalid_output_reason?: string;
  provider_calls: number;
  max_output_tokens?: number;
  card_blocks?: number;
  history_used?: number;
  history_used_range?: [number, number];
  max_estimated_tokens?: number;
  input_must_contain?: string[];
  input_must_not_contain?: string[];
  input_ordered?: string[];
  instructions_must_not_contain?: string[];
  /** Quy tắc tĩnh phải có trong instructions (vd. chỉ nhắc tên lá trong <reading_data> — review fix 2026-12-23). */
  instructions_must_contain?: string[];
  closing_user_question_tags?: number;
  question_only_in_user_question_block?: boolean;
  closing_user_context_tags?: number;
  /** Bối cảnh (đã escape) xuất hiện đúng một lần, trong khối <user_context> đứng sau </user_question>. */
  context_only_in_user_context_block?: boolean;
  no_foreign_card_names?: boolean;
};

type MetaJson = { prompt_version: string; model: string; fr: string[]; description: string };

// 78 lá Rider–Waite–Smith (tên tiếng Anh) để kiểm "không gửi lá ngoài reading" (FR-READ-005).
const MAJOR = [
  "The Fool", "The Magician", "The High Priestess", "The Empress", "The Emperor", "The Hierophant", "The Lovers",
  "The Chariot", "Strength", "The Hermit", "Wheel of Fortune", "Justice", "The Hanged Man", "Death", "Temperance",
  "The Devil", "The Tower", "The Star", "The Moon", "The Sun", "Judgement", "The World",
];
const RANKS = ["Ace", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Page", "Knight", "Queen", "King"];
const SUITS = ["Wands", "Cups", "Swords", "Pentacles"];
const ALL_CARD_NAMES = [...MAJOR, ...SUITS.flatMap((s) => RANKS.map((r) => `${r} of ${s}`))];

const root = fileURLToPath(new URL("./interpretation/", import.meta.url));
const read = <T>(dir: string, file: string): T => JSON.parse(readFileSync(join(root, dir, file), "utf8")) as T;
const cases = readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

const cfg = loadConfig({
  NODE_ENV: "test",
  AI_PROVIDER: "fake",
  DATABASE_URL: "postgresql://golden@localhost/none",
  ANONYMOUS_SESSION_SECRET: "golden-session-secret-not-used-0000000000",
});
const aiCfg = aiConfig(cfg);
if (!aiCfg.enabled) throw new Error("golden: fake AI config must be enabled");
const ai = aiCfg;

const toCards = (input: InputJson): PromptCard[] =>
  input.cards.map((c) => ({
    nameEn: c.name_en,
    nameVi: c.name_vi,
    position: c.position,
    positionLabel: c.position_label,
    orientation: c.orientation,
    keywords: c.keywords,
    meaning: c.meaning,
    imagery: c.imagery ?? null,
    topicMeaning: c.topic_meaning ?? null,
  }));
const toHistory = (input: InputJson): PromptMessage[] =>
  input.history.map((m) => ({ role: m.role, content: m.content, createdAt: new Date(m.created_at) }));
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;

async function run(name: string) {
  const input = read<InputJson>(name, "input.json");
  const raw = read<unknown>(name, "llm-response.json");
  const cards = toCards(input);
  const text = raw === null ? null : (typeof raw === "string" ? raw : JSON.stringify(raw)).split("{{TAROT_CANARY}}").join(TAROT_CANARY);
  const fake = FakeProvider.scripted(text === null ? [] : [{ text }, { text }, { text }], { modelFor: ai.modelFor });

  let ctx: PromptContext | undefined;
  let status: "COMPLETED" | "FAILED" = "FAILED";
  let errorCode: string | null = null;
  let invalidReason: string | undefined;
  // Cùng hàm ngân sách với interpretation-service (FR-READ-022): spread chuyên sâu nhận trần input/output riêng.
  const budget = readingBudget(
    cards.length,
    { maxInputTokens: input.max_input_tokens ?? ai.maxInputTokens, maxOutputTokens: ai.readingMaxOutputTokens, timeoutMs: ai.readingTimeoutMs },
    INTERPRET_PROVIDER_BUDGET_MS,
  );
  try {
    ctx = buildInterpretationContext({
      question: input.question,
      context: input.context ?? null,
      topic: input.topic,
      spreadType: input.spread_type,
      cards,
      history: toHistory(input),
      maxInputTokens: budget.maxInputTokens,
      cardLength: budget.cardLength,
    });
    const request = {
      instructions: ctx.instructions,
      input: ctx.input,
      schemaName: ctx.schemaName,
      jsonSchema: ctx.jsonSchema,
      maxOutputTokens: budget.maxOutputTokens,
      timeoutMs: budget.timeoutMs,
    };
    await withRetry(async () => validateInterpretation((await fake.interpret(request)).text, cards), {
      maxAttempts: budget.maxAttempts,
      sleep: async () => undefined,
      random: () => 0,
    });
    status = "COMPLETED";
  } catch (e) {
    errorCode = e instanceof AppError || isProviderError(e) ? e.code : `UNEXPECTED:${(e as Error).message}`;
    if (e instanceof InvalidOutputError) invalidReason = e.reason;
  }
  return { input, cards, ctx, fake, status, errorCode, invalidReason };
}

describe("interpretation golden", () => {
  it("has at least 6 cases, each with input/llm-response/expected/meta", () => {
    expect(cases.length).toBeGreaterThanOrEqual(6);
    for (const name of cases) {
      for (const file of ["input.json", "llm-response.json", "expected.json", "meta.json"]) {
        expect(existsSync(join(root, name, file)), `${name}/${file}`).toBe(true);
      }
    }
  });

  it.each(cases)("interpretation case %s", async (name) => {
    const expected = read<ExpectedJson>(name, "expected.json");
    const meta = read<MetaJson>(name, "meta.json");
    expect(meta.prompt_version).toBe(INTERPRETATION_PROMPT_VERSION);

    const { input, cards, ctx, fake, status, errorCode, invalidReason } = await run(name);
    expect({ status, errorCode }).toEqual({ status: expected.status, errorCode: expected.error_code });
    if (expected.invalid_output_reason !== undefined) expect(invalidReason).toBe(expected.invalid_output_reason);
    expect(fake.calls).toBe(expected.provider_calls);
    if (expected.max_output_tokens !== undefined) {
      expect(fake.lastRequest?.maxOutputTokens).toBe(expected.max_output_tokens);
    }
    if (!ctx) return;

    expect(ctx.promptVersion).toBe(meta.prompt_version);
    if (expected.card_blocks !== undefined) expect(count(ctx.input, "<card ")).toBe(expected.card_blocks);
    if (expected.history_used !== undefined) expect(ctx.historyUsed).toBe(expected.history_used);
    if (expected.history_used_range) {
      expect(ctx.historyUsed).toBeGreaterThanOrEqual(expected.history_used_range[0]);
      expect(ctx.historyUsed).toBeLessThanOrEqual(expected.history_used_range[1]);
    }
    if (expected.max_estimated_tokens !== undefined) {
      expect(ctx.estimatedTokens).toBeLessThanOrEqual(expected.max_estimated_tokens);
    }
    for (const s of expected.input_must_contain ?? []) expect(ctx.input, s).toContain(s);
    for (const s of expected.input_must_not_contain ?? []) expect(ctx.input, s).not.toContain(s);
    for (const s of expected.instructions_must_not_contain ?? []) expect(ctx.instructions, s).not.toContain(s);
    for (const s of expected.instructions_must_contain ?? []) expect(ctx.instructions, s).toContain(s);
    if (expected.input_ordered) {
      const positions = expected.input_ordered.map((s) => ctx.input.indexOf(s));
      expect(positions.every((p) => p >= 0)).toBe(true);
      expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    }
    if (expected.closing_user_question_tags !== undefined) {
      expect(count(ctx.input, "</user_question>")).toBe(expected.closing_user_question_tags);
    }
    if (expected.question_only_in_user_question_block) {
      const start = ctx.input.indexOf("<user_question>");
      const end = ctx.input.indexOf("</user_question>");
      const at = ctx.input.indexOf(input.question);
      expect(count(ctx.input, input.question)).toBe(1);
      expect(at > start && at < end).toBe(true);
      expect(ctx.instructions).not.toContain(input.question);
    }
    if (expected.closing_user_context_tags !== undefined) {
      expect(count(ctx.input, "</user_context>")).toBe(expected.closing_user_context_tags);
    }
    if (expected.context_only_in_user_context_block) {
      const escaped = escapeData(input.context ?? "");
      const start = ctx.input.indexOf("<user_context>");
      const end = ctx.input.indexOf("</user_context>");
      const at = ctx.input.indexOf(escaped);
      expect(escaped.length).toBeGreaterThan(0);
      expect(count(ctx.input, escaped)).toBe(1);
      expect(start).toBeGreaterThan(ctx.input.indexOf("</user_question>"));
      expect(at > start && at < end).toBe(true);
      expect(ctx.instructions).not.toContain(escaped);
    }
    if (expected.no_foreign_card_names) {
      const own = new Set(cards.map((c) => c.nameEn));
      const prompt = ctx.instructions + "\n" + ctx.input;
      const foreign = ALL_CARD_NAMES.filter((n) => !own.has(n) && prompt.includes(n));
      expect(foreign).toEqual([]);
    }
  });
});
