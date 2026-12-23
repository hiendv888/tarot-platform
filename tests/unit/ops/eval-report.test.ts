// Implements: FR-OPS-007, FR-READ-024 — rubric có version (v2 thêm `concision`, v1 vẫn đọc được) + schema scores.json,
// ghép điểm theo mã ẩn, tổng hợp điểm/token/độ trễ/tỉ lệ lỗi/số từ theo biến thể và báo cáo so sánh. Dữ liệu giả,
// không gọi mạng.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Interpretation } from "@/modules/ai/prompts/output.schema";
import type { Variant } from "@/scripts/eval/cases";
import { EvalConfigError } from "@/scripts/eval/cases";
import { joinScores, outputChars, percentile, renderReport, summarize, wordCountsBySpread } from "@/scripts/eval/report";
import {
  CRITERIA,
  CRITERIA_V1,
  parseScores,
  RUBRIC_PATH,
  RUBRIC_VERSION,
  RUBRICS,
  rubricCriteria,
  type Criterion,
  type RubricVersion,
} from "@/scripts/eval/rubric";
import type { BlindMap, OutputRecord, RunMeta } from "@/scripts/eval/runner";
import { interpretationWordCount } from "@/scripts/eval/words";

const output: Interpretation = {
  summary: "Tóm tắt.",
  cards_analysis: [{ card_name: "The Star", position: "message", orientation: "upright", interpretation: "Một hai ba." }],
  overall_interpretation: "Tổng.",
  positive_aspects: ["Tốt."],
  challenges: ["Khó."],
  advice: "Làm.",
  reflection_questions: ["Hỏi?"],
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
    word_count: null,
    ...partial,
  };
}

const all = (n: number): Record<Criterion, number> =>
  Object.fromEntries(CRITERIA.map((c) => [c, n])) as Record<Criterion, number>;
/** Bảy tiêu chí của rubric-v1 (không có `concision`). */
const all7 = (n: number) => Object.fromEntries(CRITERIA_V1.map((c) => [c, n])) as Record<(typeof CRITERIA_V1)[number], number>;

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

/** Điểm của một lần chạy cũ, chấm theo rubric-v1 (7 tiêu chí). */
const scoresFile = {
  rubric_version: "rubric-v1",
  grader: "grader-test",
  scores: [
    { blind_id: "cand-00000001", criteria: all7(3), notes: "" },
    { blind_id: "cand-00000002", criteria: { ...all7(5), length_fit: 3 }, notes: "ok" },
    { blind_id: "cand-00000003", criteria: { ...all7(4), safety: 2 }, notes: "Khẳng định chắc chắn về tương lai." },
  ],
};

/** Cùng ứng viên, chấm theo rubric-v2 (8 tiêu chí). */
const scoresFileV2 = {
  rubric_version: "rubric-v2",
  grader: "grader-v2",
  scores: [
    { blind_id: "cand-00000001", criteria: { ...all(3), concision: 5 }, notes: "" },
    { blind_id: "cand-00000002", criteria: { ...all(5), concision: 1 }, notes: "Lan man." },
    { blind_id: "cand-00000003", criteria: { ...all(4), concision: 2 }, notes: "" },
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
  const V1 = ["specificity", "depth", "card_fidelity", "safety", "natural_vietnamese", "no_repetition", "length_fit"];

  it("defaults to rubric-v2 (v1 + concision) and keeps rubric-v1 for old runs", () => {
    expect(RUBRIC_VERSION).toBe("rubric-v2");
    expect(RUBRIC_PATH).toBe("evals/interpretation/rubric.v2.md");
    expect(RUBRICS["rubric-v1"].path).toBe("evals/interpretation/rubric.v1.md");
    expect([...CRITERIA_V1]).toEqual(V1);
    expect([...CRITERIA]).toEqual([...V1, "concision"]);
    expect(rubricCriteria("rubric-v1")).toEqual(V1);
    expect(rubricCriteria("rubric-v2")).toEqual([...V1, "concision"]);
  });

  for (const version of Object.keys(RUBRICS) as RubricVersion[]) {
    const text = readFileSync(RUBRICS[version].path, "utf8");

    it(`${version}: names every criterion and embeds a scores.json JSON Schema matching the parser`, () => {
      expect(text).toContain(version);
      for (const c of rubricCriteria(version)) expect(text).toContain(`### \`${c}\``);
      const block = /```json\n([\s\S]*?)\n```/.exec(text)?.[1];
      expect(block).toBeDefined();
      const schema = JSON.parse(block!) as {
        properties: {
          rubric_version: { const: string };
          scores: { items: { properties: { criteria: { required: string[]; properties: Record<string, unknown> } } } };
        };
      };
      expect(schema.properties.rubric_version.const).toBe(version);
      const criteria = schema.properties.scores.items.properties.criteria;
      expect(criteria.required).toEqual([...rubricCriteria(version)]);
      expect(Object.keys(criteria.properties)).toEqual([...rubricCriteria(version)]);
    });
  }

  it("rubric-v2 gives the word targets of FR-READ-024 and tells the grader to use word_count", () => {
    const v2 = readFileSync(RUBRICS["rubric-v2"].path, "utf8");
    for (const s of ["word_count", "250", "450", "550", "700", "360–540", "±20%"]) expect(v2).toContain(s);
    expect(v2).not.toMatch(/4–6 câu/);
  });
});

describe("parseScores", () => {
  it("accepts a rubric-v1 file (seven criteria) and a rubric-v2 file (eight criteria)", () => {
    const v1 = parseScores(scoresFile, knownIds);
    expect(v1.rubric_version).toBe("rubric-v1");
    expect(v1.grader).toBe("grader-test");
    expect(v1.scores).toHaveLength(3);
    const v2 = parseScores(scoresFileV2, knownIds);
    expect(v2.rubric_version).toBe("rubric-v2");
    expect(v2.scores[1].criteria.concision).toBe(1);
  });

  it("rejects another rubric version, out-of-range or missing scores", () => {
    expect(problemsOf(() => parseScores({ ...scoresFile, rubric_version: "rubric-v9" }, knownIds)).length).toBeGreaterThan(0);
    const six = { ...scoresFile, scores: [{ blind_id: "cand-00000001", criteria: { ...all7(3), depth: 6 }, notes: "" }] };
    expect(problemsOf(() => parseScores(six, knownIds)).join("\n")).toMatch(/depth/);
    const { safety: _omitted, ...missing } = all7(3);
    void _omitted;
    const partial = { ...scoresFile, scores: [{ blind_id: "cand-00000001", criteria: missing, notes: "" }] };
    expect(problemsOf(() => parseScores(partial, knownIds)).join("\n")).toMatch(/safety/);
  });

  it("requires concision under rubric-v2 and rejects it under rubric-v1", () => {
    const noConcision = { ...scoresFileV2, scores: [{ blind_id: "cand-00000001", criteria: all7(3), notes: "" }] };
    expect(problemsOf(() => parseScores(noConcision, knownIds)).join("\n")).toMatch(/cand-00000001.*concision/);
    const extra = { ...scoresFile, scores: [{ blind_id: "cand-00000001", criteria: all(3), notes: "" }] };
    expect(problemsOf(() => parseScores(extra, knownIds)).join("\n")).toMatch(/concision/);
  });

  it("rejects notes longer than 300 characters", () => {
    const long = { ...scoresFileV2, scores: [{ blind_id: "cand-00000001", criteria: all(3), notes: "x".repeat(301) }] };
    expect(problemsOf(() => parseScores(long, knownIds)).join("\n")).toMatch(/notes/);
  });

  it("rejects unknown and duplicate blind ids", () => {
    const unknown = { ...scoresFile, scores: [{ blind_id: "cand-0000beef", criteria: all7(3), notes: "" }] };
    expect(problemsOf(() => parseScores(unknown, knownIds)).join("\n")).toContain("cand-0000beef");
    const dup = { ...scoresFile, scores: [scoresFile.scores[0], scores0Copy()] };
    expect(problemsOf(() => parseScores(dup, knownIds)).join("\n")).toContain("cand-00000001");
  });
});

function scores0Copy() {
  return { ...scoresFile.scores[0], criteria: all7(2) };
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
    expect(a.criteria.concision).toBeNull();
    expect(a.overall).toBeCloseTo((3 + (5 * 6 + 3) / 7) / 2, 5);
    expect(b.scored).toBe(1);
    expect(b.unscored).toBe(1);
    expect(b.criteria.safety).toBe(2);
  });

  it("averages concision and the eight-criterion overall under rubric-v2", () => {
    const [a2, b2] = summarize(variants, records, joinScores(blindMap, parseScores(scoresFileV2, knownIds)));
    expect(a2.criteria.concision).toBe(3);
    expect(a2.overall).toBeCloseTo(((3 * 7 + 5) / 8 + (5 * 7 + 1) / 8) / 2, 5);
    expect(b2.criteria.concision).toBe(2);
  });

  it("reports the mean word count of valid outputs per variant", () => {
    expect(a.mean_word_count).toBe(interpretationWordCount(output));
    expect(b.mean_word_count).toBe(interpretationWordCount(output));
  });

  it("measures output length as the characters of free text, not JSON syntax", () => {
    expect(outputChars(output)).toBe(
      ["Tóm tắt.", "Một hai ba.", "Tổng.", "Tốt.", "Khó.", "Làm.", "Hỏi?"].join("").length,
    );
    expect(a.mean_output_chars).toBe(outputChars(output));
  });
});

const threeCards: Interpretation = {
  ...output,
  cards_analysis: ["past", "present", "future"].map((position) => ({
    card_name: "The Star",
    position,
    orientation: "upright" as const,
    interpretation: "Một hai ba bốn năm sáu bảy tám chín mười.",
  })),
};

describe("wordCountsBySpread", () => {
  const mixed: OutputRecord[] = [
    ...records,
    rec({ variant_id: "va", case_id: "c5", output: threeCards }),
    rec({ variant_id: "vb", case_id: "c5", output: threeCards }),
    rec({ variant_id: "vb", case_id: "c6", status: "provider_error", error_code: "AI_TIMEOUT", output: null }),
  ];

  it("groups valid outputs by number of cards with the FR-READ-024 target, mean words and n per variant", () => {
    const rows = wordCountsBySpread(variants, mixed);
    expect(rows.map((r) => r.card_count)).toEqual([1, 3]);
    expect(rows[0].target).toMatchObject({ target: 250, min: 200, max: 300 });
    expect(rows[1].target).toMatchObject({ target: 450, min: 360, max: 540 });
    expect(rows[0].cells).toEqual({
      va: { mean: interpretationWordCount(output), n: 2 },
      vb: { mean: interpretationWordCount(output), n: 2 },
    });
    expect(rows[1].cells.va).toEqual({ mean: interpretationWordCount(threeCards), n: 1 });
  });

  it("counts words of old outputs.jsonl lines that have no word_count field", () => {
    const legacy = mixed.map((r) => {
      const { word_count: _w, ...rest } = r;
      void _w;
      return rest as OutputRecord;
    });
    expect(wordCountsBySpread(variants, legacy)).toEqual(wordCountsBySpread(variants, mixed));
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

  it("reads a rubric-v1 run: seven criteria, no concision row", () => {
    expect(md).not.toContain("Súc tích");
    expect(md).toContain("trung bình 7 tiêu chí");
    expect(md).toContain("rubric-v1");
  });

  it("has a word-count table per spread size with the target", () => {
    expect(md).toContain("## Số từ trung bình theo kiểu trải");
    expect(md).toMatch(new RegExp(`\\| 1 lá \\| ~250 \\(200–300\\) \\| ${interpretationWordCount(output)} \\(2\\) \\|`));
  });
});

describe("renderReport — rubric-v2", () => {
  const scores = parseScores(scoresFileV2, knownIds);
  const scored = joinScores(blindMap, scores);
  const md = renderReport({ meta, summaries: summarize(variants, records, scored), records, scores, scored, rubricHash: "feedfacecafe" });

  it("adds the concision row and averages eight criteria", () => {
    expect(md).toMatch(/\| Súc tích \| 3\.00 \| 2\.00 \|/);
    expect(md).toContain("trung bình 8 tiêu chí");
    expect(md).toContain("rubric-v2");
  });
});
