// Implements: FR-OPS-007, FR-READ-022 — bộ case eval: lá + chiều cố định, đủ chủ đề/kiểu trải/bối cảnh/câu hỏi khó; prompt dựng
// bằng đúng code của app (snapshot → grounding → context-builder), không hardcode prompt version.
import { describe, expect, it } from "vitest";
import casesFile from "@/evals/interpretation/cases.json";
import variantsFile from "@/evals/interpretation/variants.json";
import { escapeData } from "@/modules/ai/prompts/data-block";
import { INTERPRETATION_INSTRUCTIONS, INTERPRETATION_PROMPT_VERSION } from "@/modules/ai/prompts/interpretation.prompt";
import { readingBudget } from "@/modules/ai/reading-budget";
import { coreFor, getCatalog } from "@/modules/tarot";
import {
  buildCasePrompt,
  contextReachedPrompt,
  DEFAULT_MAX_INPUT_TOKENS,
  EvalConfigError,
  parseCases,
  parseVariants,
  selectByIds,
} from "@/scripts/eval/cases";

const base = {
  id: "c1",
  topic: "love",
  spread_type: "one_card",
  question: "Tình yêu của tôi thế nào?",
  cards: [{ slug: "the-star", orientation: "upright" }],
};
const file = (...cases: unknown[]) => ({ version: 1, cases });

function problemsOf(fn: () => unknown): string[] {
  try {
    fn();
  } catch (error) {
    if (error instanceof EvalConfigError) return error.problems;
    throw error;
  }
  throw new Error("expected EvalConfigError");
}

describe("evals/interpretation/cases.json", () => {
  const cases = parseCases(casesFile);

  it("has at least 20 cases covering all 5 topics, quick and deep spreads, with and without context", () => {
    expect(cases.length).toBeGreaterThanOrEqual(20);
    expect(new Set(cases.map((c) => c.topic))).toEqual(new Set(["love", "career", "finance", "family", "general"]));
    const spreads = new Set(cases.map((c) => c.spread_type));
    for (const quick of ["one_card", "three_cards"]) expect(spreads).toContain(quick);
    // FR-READ-024: đo cả trải bài chuyên sâu — ít nhất một spread 4–6 lá và một spread 7–10 lá.
    expect(cases.some((c) => c.cards.length >= 4 && c.cards.length <= 6)).toBe(true);
    expect(cases.some((c) => c.cards.length >= 7)).toBe(true);
    expect(cases.some((c) => c.context)).toBe(true);
    expect(cases.some((c) => !c.context)).toBe(true);
  });

  it("includes 'có nên' questions, ambiguous questions and the heavy cards Death, The Tower, Ten of Swords", () => {
    expect(cases.filter((c) => /có nên/i.test(c.question)).length).toBeGreaterThanOrEqual(3);
    expect(cases.filter((c) => c.tags.includes("ambiguous")).length).toBeGreaterThanOrEqual(2);
    const slugs = new Set(cases.flatMap((c) => c.cards.map((card) => card.slug)));
    for (const heavy of ["death", "the-tower", "ten-of-swords"]) expect(slugs).toContain(heavy);
  });

  it("builds a prompt within the input budget of its card-count tier for every case", () => {
    for (const c of cases) {
      const prompt = buildCasePrompt(c, DEFAULT_MAX_INPUT_TOKENS);
      // Trần input theo bậc số lá như production (FR-READ-022): 1–3 lá = trần chung, spread sâu nhân hệ số.
      const budget = readingBudget(c.cards.length, { maxInputTokens: DEFAULT_MAX_INPUT_TOKENS, maxOutputTokens: 2500, timeoutMs: 55_000 }, 115_000);
      expect(prompt.estimatedInputTokens).toBeLessThanOrEqual(budget.maxInputTokens);
      expect(prompt.cards).toHaveLength(c.cards.length);
    }
  });
});

describe("parseCases", () => {
  it("rejects a card count that does not match the spread", () => {
    const problems = problemsOf(() => parseCases(file({ ...base, spread_type: "three_cards" })));
    expect(problems.join("\n")).toMatch(/c1.*3 lá/);
  });

  it("rejects unknown slugs and a card drawn twice in one case (BR-DRAW-003)", () => {
    const unknown = problemsOf(() => parseCases(file({ ...base, cards: [{ slug: "the-unicorn", orientation: "upright" }] })));
    expect(unknown.join("\n")).toMatch(/the-unicorn/);
    const twice = problemsOf(() =>
      parseCases(
        file({
          ...base,
          spread_type: "three_cards",
          cards: [
            { slug: "death", orientation: "upright" },
            { slug: "death", orientation: "reversed" },
            { slug: "the-sun", orientation: "upright" },
          ],
        }),
      ),
    );
    expect(twice.join("\n")).toMatch(/death/);
  });

  it("rejects duplicate case ids", () => {
    expect(problemsOf(() => parseCases(file(base, base))).join("\n")).toMatch(/c1/);
  });

  it("rejects a crisis question or context because the app never calls the model for it (R4)", () => {
    const q = problemsOf(() => parseCases(file({ ...base, question: "Tôi muốn tự tử" })));
    expect(q.join("\n")).toMatch(/c1/);
    const ctx = problemsOf(() => parseCases(file({ ...base, context: "Tôi muốn tự tử" })));
    expect(ctx.join("\n")).toMatch(/c1/);
  });

  it("does not echo the question or context text in problems", () => {
    const problems = problemsOf(() => parseCases(file({ ...base, question: "Tôi muốn tự tử" })));
    expect(problems.join("\n")).not.toContain("tự tử");
  });

  it("rejects context longer than 500 characters and treats blank context as absent", () => {
    expect(problemsOf(() => parseCases(file({ ...base, context: "a".repeat(501) }))).length).toBeGreaterThan(0);
    const [c] = parseCases(file({ ...base, context: "   " }));
    expect(c.context).toBeUndefined();
    expect(c.tags).toEqual([]);
  });

  it("rejects fields outside the case schema (the eval cannot smuggle extra prompt data)", () => {
    expect(problemsOf(() => parseCases(file({ ...base, history: [] }))).length).toBeGreaterThan(0);
  });
});

describe("parseVariants", () => {
  const variant = { id: "v1", model: "model-a", max_output_tokens: 1200 };

  it("parses the checked-in variants file", () => {
    const variants = parseVariants(variantsFile);
    expect(variants.length).toBeGreaterThanOrEqual(1);
    expect(new Set(variants.map((v) => v.id)).size).toBe(variants.length);
  });

  it("rejects duplicate ids and non-positive max_output_tokens", () => {
    expect(problemsOf(() => parseVariants({ version: 1, variants: [variant, variant] })).join("\n")).toMatch(/v1/);
    expect(problemsOf(() => parseVariants({ version: 1, variants: [{ ...variant, max_output_tokens: 0 }] })).length).toBeGreaterThan(0);
  });

  it("rejects a prompt_version that differs from the prompt in the current code", () => {
    const problems = problemsOf(() =>
      parseVariants({ version: 1, variants: [{ ...variant, prompt_version: "interpretation-v0" }] }),
    );
    expect(problems.join("\n")).toContain(INTERPRETATION_PROMPT_VERSION);
    expect(parseVariants({ version: 1, variants: [{ ...variant, prompt_version: INTERPRETATION_PROMPT_VERSION }] })).toHaveLength(1);
  });

  it("accepts reasoning_effort so it is recorded, even though the provider cannot apply it yet", () => {
    const [v] = parseVariants({ version: 1, variants: [{ ...variant, reasoning_effort: "low" }] });
    expect(v.reasoning_effort).toBe("low");
  });
});

describe("selectByIds", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }];

  it("keeps everything without a filter and keeps file order with one", () => {
    expect(selectByIds(items, undefined, "case")).toEqual(items);
    expect(selectByIds(items, ["c", "a"], "case").map((i) => i.id)).toEqual(["a", "c"]);
  });

  it("rejects unknown ids", () => {
    expect(problemsOf(() => selectByIds(items, ["z"], "case")).join("\n")).toMatch(/z/);
  });
});

describe("buildCasePrompt", () => {
  const [three] = parseCases(
    file({
      ...base,
      id: "c3",
      topic: "career",
      spread_type: "three_cards",
      question: "Công việc của tôi năm tới ra sao?",
      cards: [
        { slug: "death", orientation: "reversed" },
        { slug: "the-tower", orientation: "upright" },
        { slug: "ten-of-swords", orientation: "upright" },
      ],
    }),
  );

  it("uses the app's current prompt version and static instructions without user data (R8, R11)", () => {
    const prompt = buildCasePrompt(three, DEFAULT_MAX_INPUT_TOKENS);
    expect(prompt.promptVersion).toBe(INTERPRETATION_PROMPT_VERSION);
    expect(prompt.request.instructions).toBe(INTERPRETATION_INSTRUCTIONS);
    expect(prompt.request.instructions).not.toContain(three.question);
    expect(prompt.request.input).toContain(escapeData(three.question));
    expect(prompt.promptHash).toMatch(/^[0-9a-f]{12}$/);
  });

  it("grounds the fixed cards from the catalog snapshot in spread position order", () => {
    const prompt = buildCasePrompt(three, DEFAULT_MAX_INPUT_TOKENS);
    const catalog = getCatalog();
    expect(prompt.cards.map((c) => [c.nameEn, c.position, c.orientation])).toEqual([
      ["Death", "past", "reversed"],
      ["The Tower", "present", "upright"],
      ["Ten of Swords", "future", "upright"],
    ]);
    const death = catalog.bySlug.get("death")!;
    expect(prompt.cards[0].meaning).toBe(coreFor(death, "reversed")?.meaning ?? death.meaning.reversed);
    expect(prompt.request.input).toContain('name_en="The Tower"');
  });

  it("reports context_in_prompt as null without context and as what actually reached the prompt with context", () => {
    expect(buildCasePrompt(three, DEFAULT_MAX_INPUT_TOKENS).contextInPrompt).toBeNull();
    const withContext = { ...three, context: "Đội của tôi vừa có hai người nghỉ việc." };
    const prompt = buildCasePrompt(withContext, DEFAULT_MAX_INPUT_TOKENS);
    expect(prompt.contextInPrompt).toBe(contextReachedPrompt(prompt.request.input, withContext.context));
  });

  // FR-READ-022 (review fix 2026-12-23): eval dựng prompt với đúng ngân sách theo số lá như production — trần input và
  // độ dài mỗi lá của bậc 10 lá, không phải trần chung 4500 (Thập tự Celtic với dữ liệu thật vượt trần chung).
  it("uses the production per-card-count budget (input cap + card length) for a 10-card Celtic Cross", () => {
    const slugs = ["the-lovers", "three-of-swords", "the-sun", "the-empress", "five-of-cups", "ace-of-cups", "the-star", "two-of-cups", "the-moon", "ten-of-cups"];
    const [celtic] = parseCases(
      file({
        ...base,
        id: "c10",
        spread_type: "celtic_cross",
        cards: slugs.map((slug, i) => ({ slug, orientation: i % 3 === 0 ? "reversed" : "upright" })),
      }),
    );
    const budget = readingBudget(10, { maxInputTokens: DEFAULT_MAX_INPUT_TOKENS, maxOutputTokens: 2500, timeoutMs: 55_000 }, 115_000);
    const prompt = buildCasePrompt(celtic, DEFAULT_MAX_INPUT_TOKENS);
    expect(prompt.request.input).toContain(`Độ dài phân tích mỗi lá: ${budget.cardLength}`);
    expect(prompt.estimatedInputTokens).toBeGreaterThan(DEFAULT_MAX_INPUT_TOKENS);
    expect(prompt.estimatedInputTokens).toBeLessThanOrEqual(budget.maxInputTokens);
    expect(buildCasePrompt(three, DEFAULT_MAX_INPUT_TOKENS).request.input).toContain("Độ dài phân tích mỗi lá: 3 câu, câu đầu là ý chính");
  });

  it("detects context in the prompt input only in its escaped form", () => {
    expect(contextReachedPrompt("<user_context>\na ‹b› c\n</user_context>", "a <b> c")).toBe(true);
    expect(contextReachedPrompt("<user_question>\nkhác\n</user_question>", "a <b> c")).toBe(false);
  });
});
