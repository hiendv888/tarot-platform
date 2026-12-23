// Implements: FR-READ-013, FR-READ-014, FR-READ-007, FR-READ-010, FR-READ-017, FR-READ-020
// Golden follow-up: tests/golden/follow-up/<case>/{input,llm-response,expected,meta}.json.
// Runner ghép đúng các mảnh mà service dùng: followUpPromptContext (lọc message theo reading, lá không kèm
// ý nghĩa, summary + overall, bối cảnh gốc nếu có) → FakeProvider.followUp (phát lại llm-response mỗi attempt) → validateFollowUp,
// bọc trong withRetry (tối đa 3 attempt). Không gọi LLM thật. expected.json viết từ FR, không chép từ output.
// `{{TAROT_CANARY}}` trong llm-response được thay bằng canary hiện hành (giả lập model làm lộ system prompt).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { aiConfig, loadConfig } from "@/lib/config";
import { AppError } from "@/lib/http/errors";
import type { PromptContext } from "@/modules/ai/context-builder";
import { followUpPromptContext } from "@/modules/ai/follow-up-context";
import { validateFollowUp } from "@/modules/ai/output-validator";
import { isProviderError } from "@/modules/ai/provider";
import { FOLLOW_UP_PROMPT_VERSION } from "@/modules/ai/prompts/follow-up.prompt";
import { TAROT_CANARY } from "@/modules/ai/prompts/system.prompt";
import { FakeProvider, parseCardTags } from "@/modules/ai/providers/fake-provider";
import { withRetry } from "@/modules/ai/retry";

type InputJson = {
  reading_id: string;
  original_question: string;
  /** Bối cảnh người dùng nhập khi tạo reading (FR-READ-020). */
  original_context?: string | null;
  locale: "vi";
  max_input_tokens?: number;
  cards: { position: string; orientation: string; display_order: number; snapshot: Record<string, unknown> }[];
  interpretation: Record<string, unknown>;
  messages: { reading_id: string | null; role: "user" | "assistant"; content: string; created_at: string }[];
  question: string;
};

type ExpectedJson = {
  status: "COMPLETED" | "FAILED";
  error_code: string | null;
  provider_calls: number;
  max_output_tokens?: number;
  card_tag_names?: string[];
  history_used?: number;
  input_must_contain?: string[];
  input_must_not_contain?: string[];
  input_ordered?: string[];
  instructions_must_not_contain?: string[];
  closing_user_question_tags?: number;
  question_only_in_user_question_block?: boolean;
  no_foreign_card_names?: boolean;
};

type MetaJson = { prompt_version: string; model: string; fr: string[]; description: string };

// 78 lá Rider–Waite–Smith (tên tiếng Anh) để kiểm "không gửi lá ngoài reading" (FR-READ-005, FR-READ-014).
const MAJOR = [
  "The Fool", "The Magician", "The High Priestess", "The Empress", "The Emperor", "The Hierophant", "The Lovers",
  "The Chariot", "Strength", "The Hermit", "Wheel of Fortune", "Justice", "The Hanged Man", "Death", "Temperance",
  "The Devil", "The Tower", "The Star", "The Moon", "The Sun", "Judgement", "The World",
];
const RANKS = ["Ace", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Page", "Knight", "Queen", "King"];
const SUITS = ["Wands", "Cups", "Swords", "Pentacles"];
const ALL_CARD_NAMES = [...MAJOR, ...SUITS.flatMap((s) => RANKS.map((r) => `${r} of ${s}`))];

const root = fileURLToPath(new URL("./follow-up/", import.meta.url));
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

const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;

async function run(name: string) {
  const input = read<InputJson>(name, "input.json");
  const raw = read<unknown>(name, "llm-response.json");
  const text = raw === null ? null : (typeof raw === "string" ? raw : JSON.stringify(raw)).split("{{TAROT_CANARY}}").join(TAROT_CANARY);
  const fake = FakeProvider.scripted(text === null ? [] : [{ text }, { text }, { text }], { modelFor: ai.modelFor });

  let ctx: PromptContext | undefined;
  let status: "COMPLETED" | "FAILED" = "FAILED";
  let errorCode: string | null = null;
  try {
    ctx = followUpPromptContext({
      readingId: input.reading_id,
      originalQuestion: input.original_question,
      originalContext: input.original_context ?? null,
      cards: input.cards.map((c) => ({ position: c.position, orientation: c.orientation, displayOrder: c.display_order, snapshot: c.snapshot })),
      interpretation: input.interpretation,
      messages: input.messages.map((m) => ({ role: m.role, content: m.content, createdAt: new Date(m.created_at), readingId: m.reading_id })),
      question: input.question,
      maxInputTokens: input.max_input_tokens ?? ai.maxInputTokens,
    });
    const request = {
      instructions: ctx.instructions,
      input: ctx.input,
      schemaName: ctx.schemaName,
      jsonSchema: ctx.jsonSchema,
      maxOutputTokens: ai.maxOutputTokens,
      timeoutMs: ai.timeoutMs,
    };
    await withRetry(async () => validateFollowUp((await fake.followUp(request)).text), { sleep: async () => undefined, random: () => 0 });
    status = "COMPLETED";
  } catch (e) {
    errorCode = e instanceof AppError || isProviderError(e) ? e.code : `UNEXPECTED:${(e as Error).message}`;
  }
  return { input, ctx, fake, status, errorCode };
}

describe("follow-up golden", () => {
  it("has at least 2 cases, each with input/llm-response/expected/meta", () => {
    expect(cases.length).toBeGreaterThanOrEqual(2);
    for (const name of cases) {
      for (const file of ["input.json", "llm-response.json", "expected.json", "meta.json"]) {
        expect(existsSync(join(root, name, file)), `${name}/${file}`).toBe(true);
      }
    }
  });

  it.each(cases)("follow-up case %s", async (name) => {
    const expected = read<ExpectedJson>(name, "expected.json");
    const meta = read<MetaJson>(name, "meta.json");
    expect(meta.prompt_version).toBe(FOLLOW_UP_PROMPT_VERSION);

    const { input, ctx, fake, status, errorCode } = await run(name);
    expect({ status, errorCode }).toEqual({ status: expected.status, errorCode: expected.error_code });
    expect(fake.calls).toBe(expected.provider_calls);
    for (const r of fake.requests) expect(r.method).toBe("followUp");
    if (expected.max_output_tokens !== undefined) expect(fake.lastRequest?.maxOutputTokens).toBe(expected.max_output_tokens);
    if (!ctx) return;

    expect(ctx.promptVersion).toBe(meta.prompt_version);
    expect(ctx.schemaName).toBe("tarot_follow_up");
    if (expected.card_tag_names) expect(parseCardTags(ctx.input).map((c) => c.name_en)).toEqual(expected.card_tag_names);
    if (expected.history_used !== undefined) expect(ctx.historyUsed).toBe(expected.history_used);
    for (const s of expected.input_must_contain ?? []) expect(ctx.input, s).toContain(s);
    for (const s of expected.input_must_not_contain ?? []) expect(ctx.input, s).not.toContain(s);
    for (const s of expected.instructions_must_not_contain ?? []) expect(ctx.instructions, s).not.toContain(s);
    if (expected.input_ordered) {
      const positions = expected.input_ordered.map((s) => ctx.input.indexOf(s));
      expect(positions.every((p) => p >= 0), JSON.stringify(positions)).toBe(true);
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
    if (expected.no_foreign_card_names) {
      const own = new Set(input.cards.map((c) => String(c.snapshot.nameEn)));
      const prompt = ctx.instructions + "\n" + ctx.input;
      const foreign = ALL_CARD_NAMES.filter((n) => !own.has(n) && prompt.includes(n));
      expect(foreign).toEqual([]);
    }
  });
});
