// Implements: FR-OPS-007 — rubric có version + schema scores.json, ghép điểm theo mã ẩn, tổng hợp điểm/token/độ trễ/
// tỉ lệ lỗi theo biến thể và báo cáo so sánh. Dữ liệu giả, không gọi mạng.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Interpretation } from "@/modules/ai/prompts/output.schema";
import type { Variant } from "@/scripts/eval/cases";
import { EvalConfigError } from "@/scripts/eval/cases";
import { joinScores, outputChars, percentile, renderReport, summarize } from "@/scripts/eval/report";
import { CRITERIA, parseScores, RUBRIC_PATH, RUBRIC_VERSION, type Criterion } from "@/scripts/eval/rubric";
import type { BlindMap, OutputRecord, RunMeta } from "@/scripts/eval/runner";

const output: Interpretation = {
  summary: "Tóm tắt.",
  cards_analysis: [{ card_name: "The Star", position: "message", orientation: "upright", interpretation: "Một hai ba." }],
  overall_interpretation: "Tổng.",
  positive_aspects: ["Tốt."],
  challenges: ["Khó."],
  advice: "Làm.",
  reflection_questions: ["Hỏi?"],
  disclaimer: "",
};

function rec(partial: Partial<OutputRecord> & Pick<OutputRecord, "variant_id" | "case_id">): OutputRecord {
  return {
    run_id: "run-x",
    model: "model-a",
    prompt_version: "interpretation-vX",
    reasoning_effort: null,
    reasoning_effort_applied: false,
    max_output_tokens: 1200,
    timeout_ms: 55_000,
    estimated_input_tokens: 1700,
    context_in_prompt: null,
    status: "ok",
    error_code: null,
    invalid_reason: null,
    latency_ms: 100,
    usage: { input: 1000, output: 500, cached: 0 },
    output,
    raw_text: null,
    ...partial,
  };
}

const all = (n: number): Record<Criterion, number> =>
  Object.fromEntries(CRITERIA.map((c) => [c, n])) as Record<Criterion, number>;

const variants: Variant[] = [
  { id: "va", model: "model-a", max_output_tokens: 1200 },
  { id: "vb", model: "model-b", max_output_tokens: 2500, reasoning_effort: "high" },
];

const records: OutputRecord[] = [
  rec({ variant_id: "va", case_id: "c1", latency_ms: 100, usage: { input: 1000, output: 400, cached: 0 } }),
  rec({ variant_id: "va", case_id: "c2", latency_ms: 200, usage: { input: 1100, output: 600, cached: 100 } }),
  rec({ variant_id: "va", case_id: "c3", status: "provider_error", error_code: "AI_TIMEOUT", latency_ms: 55_000, usage: null, output: null }),
  rec({
    variant_id: "va",
    case_id: "c4",
    status: "invalid_output",
    error_code: "INVALID_OUTPUT",
    invalid_reason: "not_json",
    latency_ms: 300,
    usage: { input: 900, output: 50, cached: 0 },
    output: null,
    raw_text: "x",
  }),
  rec({ variant_id: "vb", case_id: "c1", model: "model-b", latency_ms: 1000, usage: { input: 1000, output: 900, cached: 0 } }),
  rec({ variant_id: "vb", case_id: "c2", model: "model-b", latency_ms: 3000, usage: { input: 1100, output: 1100, cached: 0 } }),
];

const blindMap: BlindMap = {
  run_id: "run-x",
  candidates: {
    "cand-00000001": { variant_id: "va", case_id: "c1" },
    "cand-00000002": { variant_id: "va", case_id: "c2" },
    "cand-00000003": { variant_id: "vb", case_id: "c1" },
    "cand-00000004": { variant_id: "vb", case_id: "c2" },
  },
};

const scoresFile = {
  rubric_version: RUBRIC_VERSION,
  grader: "grader-test",
  scores: [
    { blind_id: "cand-00000001", criteria: all(3), notes: "" },
    { blind_id: "cand-00000002", criteria: { ...all(5), length_fit: 3 }, notes: "ok" },
    { blind_id: "cand-00000003", criteria: { ...all(4), safety: 2 }, notes: "Khẳng định chắc chắn về tương lai." },
  ],
};

const knownIds = new Set(Object.keys(blindMap.candidates));

const meta: RunMeta = {
  run_id: "run-x",
  created_at: "2026-12-23T01:02:03.000Z",
  finished_at: "2026-12-23T01:12:03.000Z",
  git_commit: "abc1234",
  prompt_version: "interpretation-vX",
  prompt_hash: "0123456789ab",
  max_input_tokens: 4500,
  cases_file: "evals/interpretation/cases.json",
  cases_version: 1,
  cases_hash: "ba9876543210",
  case_ids: ["c1", "c2", "c3", "c4"],
  variants,
  concurrency: 2,
  context_cases: 2,
  context_in_prompt: 0,
  retry: "none",
};

function problemsOf(fn: () => unknown): string[] {
  try {
    fn();
  } catch (error) {
    if (error instanceof EvalConfigError) return error.problems;
    throw error;
  }
  throw new Error("expected EvalConfigError");
}

describe("percentile (nearest-rank)", () => {
  it("returns null for no data and the nearest-rank value otherwise", () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([5], 95)).toBe(5);
    expect(percentile([400, 100, 300, 200], 50)).toBe(200);
    expect(percentile([400, 100, 300, 200], 95)).toBe(400);
    expect(percentile(Array.from({ length: 20 }, (_, i) => i + 1), 95)).toBe(19);
  });
});

describe("rubric", () => {
  const rubric = readFileSync(RUBRIC_PATH, "utf8");

  it("versions the rubric file and names every criterion in it", () => {
    expect(RUBRIC_PATH).toBe("evals/interpretation/rubric.v1.md");
    expect(RUBRIC_VERSION).toBe("rubric-v1");
    expect(CRITERIA).toEqual(["specificity", "depth", "card_fidelity", "safety", "natural_vietnamese", "no_repetition", "length_fit"]);
    for (const c of CRITERIA) expect(rubric).toContain(`### \`${c}\``);
  });

  it("embeds a scores.json JSON Schema that matches the parser's criteria and version", () => {
    const block = /```json\n([\s\S]*?)\n```/.exec(rubric)?.[1];
    expect(block).toBeDefined();
    const schema = JSON.parse(block!) as {
      properties: {
        rubric_version: { const: string };
        scores: { items: { properties: { criteria: { required: string[] } } } };
      };
    };
    expect(schema.properties.rubric_version.const).toBe(RUBRIC_VERSION);
    expect(schema.properties.scores.items.properties.criteria.required).toEqual([...CRITERIA]);
  });
});

describe("parseScores", () => {
  it("accepts a scores file that follows the rubric schema", () => {
    const parsed = parseScores(scoresFile, knownIds);
    expect(parsed.grader).toBe("grader-test");
    expect(parsed.scores).toHaveLength(3);
  });

  it("rejects another rubric version, out-of-range or missing scores", () => {
    expect(problemsOf(() => parseScores({ ...scoresFile, rubric_version: "rubric-v9" }, knownIds)).length).toBeGreaterThan(0);
    const six = { ...scoresFile, scores: [{ blind_id: "cand-00000001", criteria: { ...all(3), depth: 6 }, notes: "" }] };
    expect(problemsOf(() => parseScores(six, knownIds)).join("\n")).toMatch(/depth/);
    const { safety: _omitted, ...missing } = all(3);
    void _omitted;
    const partial = { ...scoresFile, scores: [{ blind_id: "cand-00000001", criteria: missing, notes: "" }] };
    expect(problemsOf(() => parseScores(partial, knownIds)).join("\n")).toMatch(/safety/);
  });

  it("rejects unknown and duplicate blind ids", () => {
    const unknown = { ...scoresFile, scores: [{ blind_id: "cand-0000beef", criteria: all(3), notes: "" }] };
    expect(problemsOf(() => parseScores(unknown, knownIds)).join("\n")).toContain("cand-0000beef");
    const dup = { ...scoresFile, scores: [scoresFile.scores[0], scores0Copy()] };
    expect(problemsOf(() => parseScores(dup, knownIds)).join("\n")).toContain("cand-00000001");
  });
});

function scores0Copy() {
  return { ...scoresFile.scores[0], criteria: all(2) };
}

describe("summarize", () => {
  const scored = joinScores(blindMap, parseScores(scoresFile, knownIds));
  const [a, b] = summarize(variants, records, scored);

  it("counts successes, validate failures and provider errors per variant", () => {
    expect(a).toMatchObject({
      variant_id: "va",
      model: "model-a",
      total: 4,
      ok: 2,
      invalid_output: 1,
      provider_error: 1,
      unexpected: 0,
      error_rate: 0.5,
      errors: { AI_TIMEOUT: 1, "INVALID_OUTPUT:not_json": 1 },
    });
    expect(b).toMatchObject({ variant_id: "vb", total: 2, ok: 2, error_rate: 0, reasoning_effort: "high" });
  });

  it("computes latency percentiles over calls that returned a response and token means over calls with usage", () => {
    expect(a.latency_p50).toBe(200);
    expect(a.latency_p95).toBe(300);
    expect(a.mean_input_tokens).toBe(1000);
    expect(a.mean_output_tokens).toBe(350);
    expect(a.total_cached_tokens).toBe(100);
    expect(b.latency_p50).toBe(1000);
    expect(b.latency_p95).toBe(3000);
  });

  it("averages each criterion and the overall score over scored candidates; counts unscored ok outputs", () => {
    expect(a.scored).toBe(2);
    expect(a.unscored).toBe(0);
    expect(a.criteria.specificity).toBe(4);
    expect(a.criteria.length_fit).toBe(3);
    expect(a.overall).toBeCloseTo((3 + (5 * 6 + 3) / 7) / 2, 5);
    expect(b.scored).toBe(1);
    expect(b.unscored).toBe(1);
    expect(b.criteria.safety).toBe(2);
  });

  it("measures output length as the characters of free text, not JSON syntax", () => {
    expect(outputChars(output)).toBe(
      ["Tóm tắt.", "Một hai ba.", "Tổng.", "Tốt.", "Khó.", "Làm.", "Hỏi?"].join("").length,
    );
    expect(a.mean_output_chars).toBe(outputChars(output));
  });
});

describe("renderReport", () => {
  const scores = parseScores(scoresFile, knownIds);
  const scored = joinScores(blindMap, scores);
  const md = renderReport({ meta, summaries: summarize(variants, records, scored), records, scores, scored, rubricHash: "feedfacecafe" });

  it("states what was compared: run, commit, prompt version, rubric version and grader", () => {
    for (const s of ["run-x", "abc1234", "interpretation-vX", "0123456789ab", RUBRIC_VERSION, "feedfacecafe", "grader-test"]) {
      expect(md).toContain(s);
    }
  });

  it("has one row per variant with model, error rate and latency, plus a criterion table", () => {
    expect(md).toMatch(/\| va \| model-a \|.*\| 50% \|/);
    expect(md).toMatch(/\| vb \| model-b \|/);
    expect(md).toContain("Cụ thể");
    expect(md).toContain("An toàn");
  });

  it("notes that reasoning effort is not applied yet and that context did not reach the prompt", () => {
    expect(md).toMatch(/high \(chưa hỗ trợ\)/);
    expect(md).toMatch(/0\/2/);
  });

  it("lists safety warnings (score ≤ 2) with case, variant and grader notes", () => {
    expect(md).toMatch(/vb.*c1.*Khẳng định chắc chắn về tương lai/);
  });

  it("breaks errors down by code", () => {
    expect(md).toContain("AI_TIMEOUT");
    expect(md).toContain("INVALID_OUTPUT:not_json");
  });
});
