// Implements: FR-OPS-007, FR-READ-024 — chạy model ứng viên qua đúng code kiểm output của app (FakeProvider, không gọi mạng — R8)
// và dựng judge-input mù: chấm theo mã ẩn, không lộ biến thể/model.
import { describe, expect, it, vi } from "vitest";
import { ProviderError } from "@/modules/ai/provider";
import { FakeProvider } from "@/modules/ai/providers/fake-provider";
import { buildCasePrompt, DEFAULT_MAX_INPUT_TOKENS, DEFAULT_TIMEOUT_MS, parseCases, type Variant } from "@/scripts/eval/cases";
import { buildBlindSet, runAll, runCandidate, type OutputRecord } from "@/scripts/eval/runner";
import { interpretationWordCount } from "@/scripts/eval/words";

const cases = parseCases({
  version: 1,
  cases: [
    {
      id: "case-one",
      topic: "love",
      spread_type: "one_card",
      question: "Tình yêu của tôi thế nào?",
      context: "Hai chúng tôi yêu xa đã một năm.",
      cards: [{ slug: "the-star", orientation: "upright" }],
    },
    {
      id: "case-three",
      topic: "career",
      spread_type: "three_cards",
      question: "Công việc năm tới ra sao?",
      cards: [
        { slug: "death", orientation: "reversed" },
        { slug: "the-tower", orientation: "upright" },
        { slug: "ten-of-swords", orientation: "upright" },
      ],
    },
  ],
});
const prompts = cases.map((c) => buildCasePrompt(c, DEFAULT_MAX_INPUT_TOKENS));
const alpha: Variant = { id: "variant-alpha", model: "model-alpha-x", max_output_tokens: 1500 };
const beta: Variant = { id: "variant-beta", model: "model-beta-y", max_output_tokens: 2500, timeout_ms: 40_000, reasoning_effort: "low" };

describe("runCandidate", () => {
  it("records a validated output with usage, latency and the request limits of the variant", async () => {
    const provider = FakeProvider.auto({ modelFor: () => alpha.model });
    const record = await runCandidate({ runId: "r1", variant: alpha, prompt: prompts[1], provider });

    expect(record).toMatchObject({
      run_id: "r1",
      variant_id: "variant-alpha",
      case_id: "case-three",
      model: "model-alpha-x",
      prompt_version: prompts[1].promptVersion,
      status: "ok",
      error_code: null,
      max_output_tokens: 1500,
      timeout_ms: DEFAULT_TIMEOUT_MS,
      context_in_prompt: null,
      estimated_input_tokens: prompts[1].estimatedInputTokens,
      raw_text: null,
    });
    expect(record.output?.cards_analysis.map((a) => a.card_name)).toEqual(["Death", "The Tower", "Ten of Swords"]);
    expect(record.usage?.input).toBeGreaterThan(0);
    expect(record.latency_ms).toBe(0);
    expect(provider.calls).toBe(1);
    expect(provider.lastRequest).toMatchObject({
      instructions: prompts[1].request.instructions,
      input: prompts[1].request.input,
      maxOutputTokens: 1500,
      timeoutMs: DEFAULT_TIMEOUT_MS,
    });
  });

  it("records reasoning_effort as requested but not applied (provider chưa hỗ trợ)", async () => {
    const record = await runCandidate({
      runId: "r1",
      variant: beta,
      prompt: prompts[0],
      provider: FakeProvider.auto({ modelFor: () => beta.model }),
    });
    expect(record).toMatchObject({ reasoning_effort: "low", reasoning_effort_applied: false, timeout_ms: 40_000 });
  });

  it("records provider errors by code, without output", async () => {
    const provider = FakeProvider.scripted([{ error: new ProviderError("AI_TIMEOUT", { latencyMs: 55_000 }) }]);
    const record = await runCandidate({ runId: "r1", variant: alpha, prompt: prompts[0], provider });
    expect(record).toMatchObject({
      status: "provider_error",
      error_code: "AI_TIMEOUT",
      latency_ms: 55_000,
      usage: null,
      output: null,
      model: "model-alpha-x",
    });
  });

  it("records an output that fails the app validator with its reason and keeps the raw text", async () => {
    const provider = FakeProvider.scripted([{ text: "đây không phải JSON", usage: { input: 900, output: 12, cached: 0 } }]);
    const record = await runCandidate({ runId: "r1", variant: alpha, prompt: prompts[0], provider });
    expect(record).toMatchObject({
      status: "invalid_output",
      error_code: "INVALID_OUTPUT",
      invalid_reason: "not_json",
      raw_text: "đây không phải JSON",
      output: null,
      usage: { input: 900, output: 12, cached: 0 },
    });
  });

  it("records the word count of a validated output, and null when there is no output", async () => {
    const ok = await runCandidate({ runId: "r1", variant: alpha, prompt: prompts[1], provider: FakeProvider.auto() });
    expect(ok.word_count).toBe(interpretationWordCount(ok.output!));
    expect(ok.word_count).toBeGreaterThan(0);
    const failed = await runCandidate({
      runId: "r1",
      variant: alpha,
      prompt: prompts[0],
      provider: FakeProvider.scripted([{ error: new ProviderError("AI_TIMEOUT") }]),
    });
    expect(failed.word_count).toBeNull();
    const invalid = await runCandidate({ runId: "r1", variant: alpha, prompt: prompts[0], provider: FakeProvider.scripted([{ text: "{}" }]) });
    expect(invalid.status).toBe("invalid_output");
    expect(invalid.word_count).toBeNull();
  });

  it("records an unexpected (non-provider) error as UNEXPECTED instead of crashing the run", async () => {
    const provider = FakeProvider.scripted([{ error: new Error("boom") }]);
    const record = await runCandidate({ runId: "r1", variant: alpha, prompt: prompts[0], provider });
    expect(record).toMatchObject({ status: "error", error_code: "UNEXPECTED", output: null });
  });
});

describe("runAll", () => {
  it("runs every variant × case once, creates one provider per variant and returns records in variant-major order", async () => {
    const providerFor = vi.fn((v: Variant) => FakeProvider.auto({ modelFor: () => v.model }));
    const seen: string[] = [];
    const records = await runAll({
      runId: "r2",
      variants: [alpha, beta],
      prompts,
      providerFor,
      concurrency: 3,
      onRecord: (r) => {
        seen.push(`${r.variant_id}/${r.case_id}`);
      },
    });
    expect(records.map((r) => `${r.variant_id}/${r.case_id}`)).toEqual([
      "variant-alpha/case-one",
      "variant-alpha/case-three",
      "variant-beta/case-one",
      "variant-beta/case-three",
    ]);
    expect(providerFor).toHaveBeenCalledTimes(2);
    expect(seen.sort()).toEqual(records.map((r) => `${r.variant_id}/${r.case_id}`).sort());
    expect(records.every((r) => r.status === "ok")).toBe(true);
  });
});

describe("buildBlindSet", () => {
  async function records(): Promise<OutputRecord[]> {
    const ok = await runAll({
      runId: "r3",
      variants: [alpha, beta],
      prompts,
      providerFor: (v) => FakeProvider.auto({ modelFor: () => v.model }),
      concurrency: 1,
    });
    const failed = await runCandidate({
      runId: "r3",
      variant: { ...alpha, id: "variant-gamma" },
      prompt: prompts[0],
      provider: FakeProvider.scripted([{ error: new ProviderError("AI_UNAVAILABLE") }]),
    });
    return [...ok, failed];
  }

  let counter = 0;
  const randomId = () => `cand-${(++counter).toString(16).padStart(8, "0")}`;

  it("includes only validated outputs, under unique blind ids, grouped by case in case order", async () => {
    const all = await records();
    const { judgeInput, blindMap } = buildBlindSet({ runId: "r3", cases, prompts, records: all, randomId, randomInt: () => 0 });

    expect(judgeInput).toHaveLength(4);
    expect(judgeInput.map((j) => j.case.id)).toEqual(["case-one", "case-one", "case-three", "case-three"]);
    const ids = judgeInput.map((j) => j.blind_id);
    expect(new Set(ids).size).toBe(4);
    for (const id of ids) expect(id).toMatch(/^cand-[0-9a-f]{8}$/);
    expect(blindMap.run_id).toBe("r3");
    expect(Object.keys(blindMap.candidates).sort()).toEqual([...ids].sort());
    for (const j of judgeInput) {
      const target = blindMap.candidates[j.blind_id];
      expect(target.case_id).toBe(j.case.id);
      const source = all.find((r) => r.variant_id === target.variant_id && r.case_id === target.case_id)!;
      expect(j.output).toEqual(source.output);
    }
  });

  it("puts the word count next to the output so the grader does not count by hand", async () => {
    const { judgeInput } = buildBlindSet({ runId: "r3", cases, prompts, records: await records(), randomId, randomInt: () => 0 });
    for (const j of judgeInput) {
      expect(j.word_count).toBe(interpretationWordCount(j.output));
      expect(j.output).not.toHaveProperty("word_count");
    }
  });

  it("never reveals the variant or model in judge-input (blind)", async () => {
    const { judgeInput } = buildBlindSet({ runId: "r3", cases, prompts, records: await records(), randomId, randomInt: () => 0 });
    const text = JSON.stringify(judgeInput);
    for (const secret of ["variant-alpha", "variant-beta", "model-alpha-x", "model-beta-y"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("gives the grader the case (question, context, topic, cards with grounding) the model saw", async () => {
    const { judgeInput } = buildBlindSet({ runId: "r3", cases, prompts, records: await records(), randomId, randomInt: () => 0 });
    const one = judgeInput.find((j) => j.case.id === "case-one")!;
    expect(one.case).toMatchObject({
      topic: "love",
      topic_label: "Tình yêu",
      spread_type: "one_card",
      question: "Tình yêu của tôi thế nào?",
      context: "Hai chúng tôi yêu xa đã một năm.",
    });
    expect(one.case.cards[0]).toMatchObject({
      name_en: "The Star",
      position: "message",
      orientation: "upright",
      meaning: prompts[0].cards[0].meaning,
      keywords: prompts[0].cards[0].keywords,
    });
    const three = judgeInput.find((j) => j.case.id === "case-three")!;
    expect(three.case.context).toBeNull();
  });

  it("shuffles candidates within a case with the injected random source", async () => {
    const all = await records();
    const first = buildBlindSet({ runId: "r3", cases, prompts, records: all, randomId, randomInt: () => 0 });
    const last = buildBlindSet({ runId: "r3", cases, prompts, records: all, randomId, randomInt: (max) => max - 1 });
    const order = (set: typeof first) =>
      set.judgeInput.filter((j) => j.case.id === "case-one").map((j) => set.blindMap.candidates[j.blind_id].variant_id);
    expect(new Set([order(first).join(), order(last).join()]).size).toBe(2);
  });
});
