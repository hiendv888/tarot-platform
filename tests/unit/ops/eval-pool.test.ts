// Implements: FR-OPS-007, FR-READ-024 — chấm blind gộp nhiều lần chạy: `pool` gộp judge-input của nhiều run dưới mã ẩn
// mới không trùng, xáo trộn trong từng case (CSPRNG), chia shard theo case; `split-scores` tách điểm các shard về
// scores.json của từng run theo bản đồ mã ẩn. Dữ liệu giả + FakeProvider, không gọi mạng (R8).
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Interpretation } from "@/modules/ai/prompts/output.schema";
import { FakeProvider } from "@/modules/ai/providers/fake-provider";
import { EvalConfigError } from "@/scripts/eval/cases";
import { runCli, type CliDeps } from "@/scripts/eval/cli";
import { buildPool, splitPoolScores, type PoolMap, type PoolRun } from "@/scripts/eval/pool";
import { CRITERIA, CRITERIA_V1, RUBRIC_VERSION } from "@/scripts/eval/rubric";
import type { BlindMap, JudgeCase, JudgeInputRecord } from "@/scripts/eval/runner";
import { interpretationWordCount } from "@/scripts/eval/words";

function judgeCase(id: string): JudgeCase {
  return {
    id,
    topic: "love",
    topic_label: "Tình yêu",
    spread_type: "one_card",
    question: "Câu hỏi giả?",
    context: null,
    cards: [
      {
        name_en: "The Star",
        name_vi: "Ngôi Sao",
        position: "message",
        position_label: "Thông điệp",
        orientation: "upright",
        keywords: ["hy vọng"],
        meaning: "Nghĩa giả.",
        topic_meaning: null,
        imagery: null,
      },
    ],
  };
}

function outputFor(tag: string): Interpretation {
  return {
    summary: `Tóm tắt ${tag}.`,
    cards_analysis: [{ card_name: "The Star", position: "message", orientation: "upright", interpretation: `Phân tích ${tag} hai ba.` }],
    overall_interpretation: "Tổng.",
    positive_aspects: ["Tốt."],
    challenges: ["Khó."],
    advice: "Làm.",
    reflection_questions: ["Hỏi?"],
  };
}

/** Một run giả: mỗi phần tử [blindId, caseId, variantId]. Dòng judge-input cũ (trước rubric-v2) không có word_count. */
function fakeRun(runId: string, rows: [string, string, string][], legacy = false): PoolRun {
  const blindMap: BlindMap = { run_id: runId, candidates: {} };
  const judgeInput = rows.map(([blindId, caseId, variantId]) => {
    blindMap.candidates[blindId] = { variant_id: variantId, case_id: caseId };
    const output = outputFor(`${runId}-${blindId}`);
    return legacy
      ? { blind_id: blindId, case: judgeCase(caseId), output }
      : { blind_id: blindId, case: judgeCase(caseId), word_count: interpretationWordCount(output), output };
  });
  return { runId, dir: `evals/out/${runId}`, judgeInput, blindMap };
}

const runA = fakeRun("run-a", [
  ["cand-000000a1", "case-a", "v3"],
  ["cand-000000a2", "case-a", "v3-luna"],
  ["cand-000000a3", "case-b", "v3"],
]);
const runB = fakeRun(
  "run-b",
  [
    ["cand-000000b1", "case-a", "v5"],
    ["cand-000000b2", "case-c", "v5"],
    ["cand-000000b3", "case-c", "v5-luna"],
  ],
  true,
);

function counterIds() {
  let n = 0;
  return () => `cand-${(++n).toString(16).padStart(8, "0")}`;
}

function problemsOf(fn: () => unknown): string[] {
  try {
    fn();
  } catch (error) {
    if (error instanceof EvalConfigError) return error.problems;
    throw error;
  }
  throw new Error("expected EvalConfigError");
}

const sourceOf = (map: PoolMap, poolId: string) => {
  const target = map.candidates[poolId];
  const run = [runA, runB].find((r) => r.runId === target.run_id)!;
  return run.judgeInput.find((j) => j.blind_id === target.blind_id)!;
};

describe("buildPool", () => {
  it("pools every candidate of every run under fresh unique blind ids and records where each came from", () => {
    const { shards, poolMap } = buildPool({ runs: [runA, runB], shards: 1, randomId: counterIds(), randomInt: () => 0 });

    const pooled = shards.flat();
    expect(pooled).toHaveLength(6);
    const ids = pooled.map((j) => j.blind_id);
    expect(new Set(ids).size).toBe(6);
    for (const id of ids) expect(id).toMatch(/^cand-[0-9a-f]{8}$/);
    expect(Object.keys(poolMap.candidates).sort()).toEqual([...ids].sort());
    expect(poolMap.rubric_version).toBe(RUBRIC_VERSION);
    expect(poolMap.runs).toEqual([
      { run_id: "run-a", dir: "evals/out/run-a", candidates: 3 },
      { run_id: "run-b", dir: "evals/out/run-b", candidates: 3 },
    ]);
    for (const j of pooled) {
      const source = sourceOf(poolMap, j.blind_id);
      expect(poolMap.candidates[j.blind_id].case_id).toBe(j.case.id);
      expect(j.case).toEqual(source.case);
      expect(j.output).toEqual(source.output);
    }
  });

  it("adds word_count outside output, also for judge-input written before rubric-v2", () => {
    const { shards } = buildPool({ runs: [runA, runB], shards: 1, randomId: counterIds(), randomInt: () => 0 });
    for (const j of shards.flat()) {
      expect(j.word_count).toBe(interpretationWordCount(j.output));
      expect(j.output).not.toHaveProperty("word_count");
    }
  });

  it("keeps the candidates of a case together, cases in first-seen order, and shuffles within each case", () => {
    const randomInt = vi.fn((max: number) => max - 1);
    const { shards } = buildPool({ runs: [runA, runB], shards: 1, randomId: counterIds(), randomInt });
    expect(shards[0].map((j) => j.case.id)).toEqual(["case-a", "case-a", "case-a", "case-b", "case-c", "case-c"]);
    // Fisher–Yates: một lần rút cho mỗi vị trí từ cuối về 1, trong từng case có ≥ 2 ứng viên.
    expect(randomInt.mock.calls.map((c) => c[0])).toEqual([3, 2, 2]);

    const keep = buildPool({ runs: [runA, runB], shards: 1, randomId: counterIds(), randomInt: (max) => max - 1 }).poolMap;
    const swap = buildPool({ runs: [runA, runB], shards: 1, randomId: counterIds(), randomInt: () => 0 }).poolMap;
    const order = (m: PoolMap) => Object.values(m.candidates).map((c) => c.blind_id);
    expect(order(keep)).toEqual(["cand-000000a1", "cand-000000a2", "cand-000000b1", "cand-000000a3", "cand-000000b2", "cand-000000b3"]);
    expect(order(swap)).not.toEqual(order(keep));
  });

  it("splits into N shards by whole cases, balancing candidate counts", () => {
    const { shards, poolMap } = buildPool({ runs: [runA, runB], shards: 2, randomId: counterIds(), randomInt: () => 0 });
    expect(shards).toHaveLength(2);
    expect(shards.map((s) => s.length)).toEqual([3, 3]);
    expect(poolMap.shards).toEqual([
      { judge_input: "judge-input-1.jsonl", scores: "scores-1.json", case_ids: ["case-a"], candidates: 3 },
      { judge_input: "judge-input-2.jsonl", scores: "scores-2.json", case_ids: ["case-b", "case-c"], candidates: 3 },
    ]);
    for (const [index, shard] of shards.entries()) {
      for (const j of shard) expect(poolMap.candidates[j.blind_id].shard).toBe(index + 1);
    }
  });

  it("uses CSPRNG ids by default", () => {
    const { shards } = buildPool({ runs: [runA, runB], shards: 3 });
    const ids = shards.flat().map((j) => j.blind_id);
    expect(new Set(ids).size).toBe(6);
    for (const id of ids) expect(id).toMatch(/^cand-[0-9a-f]{8}$/);
  });

  it("rejects duplicate runs, unknown blind ids, an empty pool and more shards than cases", () => {
    expect(problemsOf(() => buildPool({ runs: [runA, runA], shards: 1 })).join("\n")).toContain("run-a");
    const broken: PoolRun = { ...runA, blindMap: { run_id: "run-a", candidates: {} } };
    expect(problemsOf(() => buildPool({ runs: [broken], shards: 1 })).join("\n")).toContain("cand-000000a1");
    const empty: PoolRun = { runId: "run-e", dir: "x", judgeInput: [], blindMap: { run_id: "run-e", candidates: {} } };
    expect(problemsOf(() => buildPool({ runs: [empty], shards: 1 })).length).toBeGreaterThan(0);
    expect(problemsOf(() => buildPool({ runs: [runA, runB], shards: 4 })).join("\n")).toMatch(/shard/);
    expect(problemsOf(() => buildPool({ runs: [runA, runB], shards: 0 })).join("\n")).toMatch(/shard/);
  });
});

const all = (n: number) => Object.fromEntries(CRITERIA.map((c) => [c, n]));

describe("splitPoolScores", () => {
  const { shards, poolMap } = buildPool({ runs: [runA, runB], shards: 2, randomId: counterIds(), randomInt: () => 0 });
  const scoresOf = (shard: JudgeInputRecord[], grader: string, value: number) => ({
    rubric_version: RUBRIC_VERSION,
    grader,
    scores: shard.map((j) => ({ blind_id: j.blind_id, criteria: all(value), notes: `điểm ${j.blind_id}` })),
  });

  it("maps every shard score back to the original blind id of its run", () => {
    const files = [
      { name: "scores-1.json", raw: scoresOf(shards[0], "grader-1", 4) },
      { name: "scores-2.json", raw: scoresOf(shards[1], "grader-2", 5) },
    ];
    const result = splitPoolScores(poolMap, files);

    expect(result.map((r) => r.run_id)).toEqual(["run-a", "run-b"]);
    for (const r of result) {
      expect(r.scored).toBe(3);
      expect(r.total).toBe(3);
      expect(r.scores.rubric_version).toBe(RUBRIC_VERSION);
      expect(r.scores.grader).toBe("grader-1, grader-2");
      const run = r.run_id === "run-a" ? runA : runB;
      expect(r.scores.scores.map((s) => s.blind_id).sort()).toEqual(Object.keys(run.blindMap.candidates).sort());
    }
    // Điểm và ghi chú đi theo đúng ứng viên.
    for (const shard of shards) {
      for (const j of shard) {
        const target = poolMap.candidates[j.blind_id];
        const entry = result.find((r) => r.run_id === target.run_id)!.scores.scores.find((s) => s.blind_id === target.blind_id)!;
        expect(entry.notes).toBe(`điểm ${j.blind_id}`);
        expect(entry.criteria.specificity).toBe(target.shard === 1 ? 4 : 5);
      }
    }
  });

  it("counts unscored candidates per run instead of failing", () => {
    const result = splitPoolScores(poolMap, [{ name: "scores-1.json", raw: scoresOf(shards[0], "g", 3) }]);
    const scored = Object.fromEntries(result.map((r) => [r.run_id, `${r.scored}/${r.total}`]));
    expect(scored).toEqual({ "run-a": "2/3", "run-b": "1/3" });
  });

  it("accepts rubric-v1 scores (seven criteria) for old pools", () => {
    const v1 = {
      rubric_version: "rubric-v1",
      grader: "g",
      scores: shards[0].map((j) => ({ blind_id: j.blind_id, criteria: Object.fromEntries(CRITERIA_V1.map((c) => [c, 3])), notes: "" })),
    };
    const [a] = splitPoolScores(poolMap, [{ name: "scores-1.json", raw: v1 }]);
    expect(a.scores.rubric_version).toBe("rubric-v1");
    expect(a.scores.scores[0].criteria).not.toHaveProperty("concision");
  });

  it("rejects unknown ids, the same candidate in two files, mixed rubric versions and schema errors — naming the file", () => {
    const unknown = { ...scoresOf(shards[0], "g", 3), scores: [{ blind_id: "cand-0000beef", criteria: all(3), notes: "" }] };
    expect(problemsOf(() => splitPoolScores(poolMap, [{ name: "scores-1.json", raw: unknown }])).join("\n")).toMatch(
      /scores-1\.json.*cand-0000beef/,
    );

    const twice = [
      { name: "scores-1.json", raw: scoresOf(shards[0], "g", 3) },
      { name: "scores-x.json", raw: scoresOf(shards[0].slice(0, 1), "g", 3) },
    ];
    expect(problemsOf(() => splitPoolScores(poolMap, twice)).join("\n")).toContain(shards[0][0].blind_id);

    const v1 = { rubric_version: "rubric-v1", grader: "g", scores: [] };
    const mixed = [
      { name: "scores-1.json", raw: scoresOf(shards[0], "g", 3) },
      { name: "scores-2.json", raw: v1 },
    ];
    expect(problemsOf(() => splitPoolScores(poolMap, mixed)).join("\n")).toMatch(/rubric/);

    const { concision: _dropped, ...seven } = all(3);
    void _dropped;
    const missing = { ...scoresOf(shards[1], "g", 3), scores: [{ blind_id: shards[1][0].blind_id, criteria: seven, notes: "" }] };
    expect(problemsOf(() => splitPoolScores(poolMap, [{ name: "scores-2.json", raw: missing }])).join("\n")).toMatch(
      /scores-2\.json.*concision/,
    );
  });
});

const root = process.cwd();

function harness() {
  const out: string[] = [];
  const err: string[] = [];
  const deps: CliDeps = {
    root,
    env: { OPENAI_API_KEY: "test-only-key" },
    io: { out: (line) => out.push(line), err: (line) => err.push(line) },
    createProvider: (_apiKey, model) => FakeProvider.auto({ modelFor: () => model }),
    now: () => new Date("2026-12-23T01:02:03Z"),
    gitCommit: () => "abc1234",
  };
  return { deps, out, err };
}

const tmp = () => mkdtempSync(join(tmpdir(), "eval-pool-"));
const readJsonl = (path: string) =>
  readFileSync(path, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l) as JudgeInputRecord);
const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;

describe("eval CLI — pool and split-scores", () => {
  async function twoRuns() {
    const base = tmp();
    const run1 = join(base, "run1");
    const run2 = join(base, "run2");
    const cases = "love-1-ambiguous,career-3-promotion,general-1-ambiguous";
    expect(await runCli(["run", "--cases", cases, "--variants", "sol-1200", "--out", run1], harness().deps)).toBe(0);
    const second = harness();
    second.deps.now = () => new Date("2026-12-23T02:02:03Z");
    expect(await runCli(["run", "--cases", cases, "--variants", "sol-2500,luna-2500", "--out", run2], second.deps)).toBe(0);
    return { base, run1, run2 };
  }

  it("pools the judge-input of several runs into shards by case, hiding variants and run origin", async () => {
    const { base, run1, run2 } = await twoRuns();
    const pool = join(base, "pool");
    const h = harness();
    expect(await runCli(["pool", run1, run2, "--out", pool, "--shards", "2"], h.deps)).toBe(0);

    expect(readdirSync(pool).sort()).toEqual(["judge-input-1.jsonl", "judge-input-2.jsonl", "pool-map.json"]);
    const shard1 = readJsonl(join(pool, "judge-input-1.jsonl"));
    const shard2 = readJsonl(join(pool, "judge-input-2.jsonl"));
    expect(shard1.length + shard2.length).toBe(9);
    const casesOf = (s: JudgeInputRecord[]) => new Set(s.map((j) => j.case.id));
    for (const id of casesOf(shard1)) expect(casesOf(shard2).has(id)).toBe(false);
    for (const j of [...shard1, ...shard2]) expect(j.word_count).toBe(interpretationWordCount(j.output));

    const text = readFileSync(join(pool, "judge-input-1.jsonl"), "utf8") + readFileSync(join(pool, "judge-input-2.jsonl"), "utf8");
    for (const hidden of ["sol-1200", "sol-2500", "luna-2500", "gpt-6.2-sol", "gpt-6-luna", "run1", "run2"]) expect(text).not.toContain(hidden);
    const originals = [run1, run2].flatMap((d) => Object.keys((readJson(join(d, "blind-map.json")) as BlindMap).candidates));
    for (const id of originals) expect(text).not.toContain(id);

    const printed = h.out.join("\n");
    expect(printed).toContain("judge-input-1.jsonl");
    expect(printed).toContain("scores-1.json");
    expect(printed).toContain("rubric.v2.md");
    expect(printed).toContain("split-scores");
  });

  it("splits shard scores back into each run's scores.json, then report works per run", async () => {
    const { base, run1, run2 } = await twoRuns();
    const pool = join(base, "pool");
    expect(await runCli(["pool", run1, run2, "--out", pool, "--shards", "2"], harness().deps)).toBe(0);
    for (const k of [1, 2]) {
      const shard = readJsonl(join(pool, `judge-input-${k}.jsonl`));
      const scores = { rubric_version: RUBRIC_VERSION, grader: `grader-${k}`, scores: shard.map((j) => ({ blind_id: j.blind_id, criteria: all(4), notes: "" })) };
      writeFileSync(join(pool, `scores-${k}.json`), JSON.stringify(scores));
    }

    const h = harness();
    expect(await runCli(["split-scores", pool, run1, run2], h.deps)).toBe(0);
    for (const dir of [run1, run2]) {
      const scores = readJson(join(dir, "scores.json")) as { rubric_version: string; scores: { blind_id: string }[] };
      const blind = readJson(join(dir, "blind-map.json")) as BlindMap;
      expect(scores.rubric_version).toBe(RUBRIC_VERSION);
      expect(scores.scores.map((s) => s.blind_id).sort()).toEqual(Object.keys(blind.candidates).sort());
      expect(await runCli(["report", dir], harness().deps)).toBe(0);
      expect(readFileSync(join(dir, "report.md"), "utf8")).toContain("grader-1, grader-2");
    }
    expect(h.out.join("\n")).toMatch(/3\/3/);
    expect(h.out.join("\n")).toMatch(/6\/6/);

    // Không ghi đè scores.json đã có, trừ khi --force.
    const again = harness();
    expect(await runCli(["split-scores", pool, run1, run2], again.deps)).toBe(1);
    expect(again.err.join("\n")).toContain("scores.json");
    expect(await runCli(["split-scores", pool, run1, run2, "--force"], harness().deps)).toBe(0);
  });

  it("requires exactly the pooled runs and graded shard files", async () => {
    const { base, run1, run2 } = await twoRuns();
    const pool = join(base, "pool");
    expect(await runCli(["pool", run1, run2, "--out", pool], harness().deps)).toBe(0);

    const none = harness();
    expect(await runCli(["split-scores", pool, run1, run2], none.deps)).toBe(1);
    expect(none.err.join("\n")).toContain("scores-1.json");

    const shard = readJsonl(join(pool, "judge-input-1.jsonl"));
    writeFileSync(
      join(pool, "scores-1.json"),
      JSON.stringify({ rubric_version: RUBRIC_VERSION, grader: "g", scores: shard.map((j) => ({ blind_id: j.blind_id, criteria: all(4), notes: "" })) }),
    );
    const missingRun = harness();
    expect(await runCli(["split-scores", pool, run1], missingRun.deps)).toBe(1);
    expect(missingRun.err.join("\n")).toMatch(/run2|20261223-020203/);
    expect(existsSync(join(run1, "scores.json"))).toBe(false);

    const other = join(base, "run3");
    const third = harness();
    third.deps.now = () => new Date("2026-12-23T03:02:03Z");
    expect(await runCli(["run", "--cases", "love-1-ambiguous", "--variants", "sol-1200", "--out", other], third.deps)).toBe(0);
    const extra = harness();
    expect(await runCli(["split-scores", pool, run1, run2, other], extra.deps)).toBe(1);
    expect(extra.err.join("\n")).toContain("20261223-030203");
    expect(existsSync(join(run1, "scores.json"))).toBe(false);
  });

  it("refuses an existing pool directory and bad usage", async () => {
    const { base, run1 } = await twoRuns();
    const pool = join(base, "pool");
    expect(await runCli(["pool", run1, "--out", pool], harness().deps)).toBe(0);
    expect(await runCli(["pool", run1, "--out", pool], harness().deps)).toBe(1);
    expect(await runCli(["pool", "--out", join(base, "p2")], harness().deps)).toBe(2);
    expect(await runCli(["pool", run1, "--out", join(base, "p3"), "--shards", "0"], harness().deps)).toBe(2);
    expect(await runCli(["pool", run1, "--out", join(base, "p4"), "--shards", "9"], harness().deps)).toBe(1);
    expect(await runCli(["split-scores", pool], harness().deps)).toBe(2);
    expect(await runCli(["pool", join(base, "nope"), "--out", join(base, "p5")], harness().deps)).toBe(1);
  });
});
