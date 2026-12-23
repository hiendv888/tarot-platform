// Implements: FR-OPS-007 — CLI eval: `run` (dry-run không cần key; thiếu OPENAI_API_KEY thì thoát, không gọi gì),
// ghi outputs/judge-input/blind-map; `report <run>` ghép scores.json. Provider là FakeProvider, không gọi mạng (R8).
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import pkg from "@/package.json";
import { FakeProvider } from "@/modules/ai/providers/fake-provider";
import { runCli, type CliDeps } from "@/scripts/eval/cli";
import { CRITERIA, CRITERIA_V1, RUBRIC_PATH, RUBRIC_VERSION } from "@/scripts/eval/rubric";
import type { Interpretation } from "@/modules/ai/prompts/output.schema";
import { interpretationWordCount } from "@/scripts/eval/words";

const root = process.cwd();

function harness(env: Record<string, string | undefined>) {
  const out: string[] = [];
  const err: string[] = [];
  const createProvider = vi.fn((_apiKey: string, model: string) => FakeProvider.auto({ modelFor: () => model }));
  const deps: CliDeps = {
    root,
    env,
    io: { out: (line) => out.push(line), err: (line) => err.push(line) },
    createProvider,
    now: () => new Date("2026-12-23T01:02:03Z"),
    gitCommit: () => "abc1234",
  };
  return { deps, out, err, createProvider };
}

const tmp = () => mkdtempSync(join(tmpdir(), "eval-cli-"));
const readJsonl = (path: string) =>
  readFileSync(path, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l) as Record<string, unknown>);

describe("eval CLI — run --dry-run", () => {
  it("builds every prompt and prints token estimates without a key, a provider or any file", async () => {
    const h = harness({});
    const outDir = join(tmp(), "never");
    const code = await runCli(["--dry-run", "--out", outDir], h.deps);

    expect(code).toBe(0);
    const text = h.out.join("\n");
    expect(text).toMatch(/dry run/i);
    expect(text).toContain("love-1-ambiguous");
    expect(text).toContain("general-1-should-sue");
    expect(text).toMatch(/token input/i);
    expect(h.createProvider).not.toHaveBeenCalled();
    expect(existsSync(outDir)).toBe(false);
  });

  it("accepts the explicit `run` subcommand and filters", async () => {
    const h = harness({});
    const code = await runCli(["run", "--dry-run", "--cases", "career-1-vague", "--variants", "sol-1200"], h.deps);
    expect(code).toBe(0);
    const text = h.out.join("\n");
    expect(text).toContain("career-1-vague");
    expect(text).not.toContain("love-1-ambiguous");
  });

  it("fails closed per case when a prompt cannot be built within AI_MAX_INPUT_TOKENS (R7)", async () => {
    const h = harness({ AI_MAX_INPUT_TOKENS: "100" });
    expect(await runCli(["--dry-run", "--cases", "career-1-vague"], h.deps)).toBe(1);
    expect(h.err.join("\n")).toMatch(/career-1-vague.*TOKEN_BUDGET_EXCEEDED/);
  });

  it("fails on an unknown case id", async () => {
    const h = harness({});
    expect(await runCli(["--dry-run", "--cases", "no-such-case"], h.deps)).toBe(1);
    expect(h.err.join("\n")).toContain("no-such-case");
  });
});

describe("eval CLI — run without a key", () => {
  it("exits with guidance and calls nothing when OPENAI_API_KEY is missing", async () => {
    const h = harness({ OPENAI_API_KEY: "  " });
    const outDir = join(tmp(), "never");
    const code = await runCli(["run", "--out", outDir], h.deps);

    expect(code).toBe(2);
    expect(h.err.join("\n")).toContain("OPENAI_API_KEY");
    expect(h.err.join("\n")).toContain("--env-file");
    expect(h.createProvider).not.toHaveBeenCalled();
    expect(existsSync(outDir)).toBe(false);
  });
});

describe("eval CLI — run then report", () => {
  const key = "test-only-key";

  async function runSmall() {
    const h = harness({ OPENAI_API_KEY: key });
    const dir = join(tmp(), "run1");
    const code = await runCli(
      ["run", "--cases", "love-1-ambiguous,career-3-promotion", "--variants", "sol-1200,luna-2500", "--out", dir],
      h.deps,
    );
    return { h, dir, code };
  }

  it("calls the candidate models once per variant with the key from env and writes the run files", async () => {
    const { h, dir, code } = await runSmall();
    expect(code).toBe(0);
    expect(h.createProvider.mock.calls.map((c) => c[1]).sort()).toEqual(["gpt-6-luna", "gpt-6.2-sol"]);
    expect(h.createProvider.mock.calls.every((c) => c[0] === key)).toBe(true);
    expect(readdirSync(dir).sort()).toEqual(["blind-map.json", "judge-input.jsonl", "outputs.jsonl", "run.json"]);

    const outputs = readJsonl(join(dir, "outputs.jsonl"));
    expect(outputs).toHaveLength(4);
    expect(outputs.every((o) => o.status === "ok" && typeof o.prompt_version === "string")).toBe(true);
    for (const o of outputs) expect(o.word_count).toBe(interpretationWordCount(o.output as Interpretation));

    const judge = readJsonl(join(dir, "judge-input.jsonl"));
    expect(judge).toHaveLength(4);
    for (const j of judge) expect(j.word_count).toBe(interpretationWordCount(j.output as Interpretation));
    const judgeText = readFileSync(join(dir, "judge-input.jsonl"), "utf8");
    for (const hidden of ["gpt-6.2-sol", "gpt-6-luna", "sol-1200", "luna-2500"]) expect(judgeText).not.toContain(hidden);

    const meta = JSON.parse(readFileSync(join(dir, "run.json"), "utf8")) as Record<string, unknown>;
    expect(meta).toMatchObject({
      git_commit: "abc1234",
      case_ids: ["love-1-ambiguous", "career-3-promotion"],
      retry: "none",
      rubric_version: "rubric-v2",
      rubric_path: "evals/interpretation/rubric.v2.md",
    });
    expect(meta.finished_at).toEqual(expect.any(String));
    expect(JSON.stringify(meta)).not.toContain(key);
    expect(h.out.join("\n")).not.toContain(key);
    expect(h.out.join("\n")).toContain(RUBRIC_VERSION);
    expect(h.out.join("\n")).toContain(RUBRIC_PATH);
  });

  it("refuses to overwrite an existing run directory", async () => {
    const { dir } = await runSmall();
    const h = harness({ OPENAI_API_KEY: key });
    expect(await runCli(["run", "--cases", "love-1-ambiguous", "--out", dir], h.deps)).toBe(1);
    expect(h.createProvider).not.toHaveBeenCalled();
  });

  it("writes report.md from scores.json graded by blind id", async () => {
    const { dir } = await runSmall();
    const blind = JSON.parse(readFileSync(join(dir, "blind-map.json"), "utf8")) as { candidates: Record<string, unknown> };
    const scores = {
      rubric_version: RUBRIC_VERSION,
      grader: "grader-test",
      scores: Object.keys(blind.candidates).map((blind_id) => ({
        blind_id,
        criteria: Object.fromEntries(CRITERIA.map((c) => [c, 4])),
        notes: "",
      })),
    };
    writeFileSync(join(dir, "scores.json"), JSON.stringify(scores));

    const h = harness({});
    expect(await runCli(["report", dir], h.deps)).toBe(0);
    const md = readFileSync(join(dir, "report.md"), "utf8");
    expect(md).toContain("sol-1200");
    expect(md).toContain("luna-2500");
    expect(md).toContain("grader-test");
    expect(h.out.join("\n")).toContain("report.md");
  });

  it("still reports an old run: run.json without rubric, outputs without word_count, scores graded with rubric-v1", async () => {
    const { dir } = await runSmall();
    const metaPath = join(dir, "run.json");
    const { rubric_version: _v, rubric_path: _p, ...oldMeta } = JSON.parse(readFileSync(metaPath, "utf8")) as Record<string, unknown>;
    void _v;
    void _p;
    writeFileSync(metaPath, JSON.stringify(oldMeta));
    const oldOutputs = readJsonl(join(dir, "outputs.jsonl")).map(({ word_count: _w, ...rest }) => {
      void _w;
      return JSON.stringify(rest);
    });
    writeFileSync(join(dir, "outputs.jsonl"), `${oldOutputs.join("\n")}\n`);
    const blind = JSON.parse(readFileSync(join(dir, "blind-map.json"), "utf8")) as { candidates: Record<string, unknown> };
    const scores = {
      rubric_version: "rubric-v1",
      grader: "grader-old",
      scores: Object.keys(blind.candidates).map((blind_id) => ({
        blind_id,
        criteria: Object.fromEntries(CRITERIA_V1.map((c) => [c, 3])),
        notes: "",
      })),
    };
    writeFileSync(join(dir, "scores.json"), JSON.stringify(scores));

    expect(await runCli(["report", dir], harness({}).deps)).toBe(0);
    const md = readFileSync(join(dir, "report.md"), "utf8");
    expect(md).toContain("rubric-v1");
    expect(md).not.toContain("Súc tích");
    expect(md).toContain("## Số từ trung bình theo kiểu trải");
    expect(md).toMatch(/\| 3 lá \| ~450 \(360–540\) \| \d+ \(1\) \| \d+ \(1\) \|/);
  });

  it("fails with grading guidance when scores.json is missing, and lists problems when it is invalid", async () => {
    const { dir } = await runSmall();
    const missing = harness({});
    expect(await runCli(["report", dir], missing.deps)).toBe(1);
    expect(missing.err.join("\n")).toContain("rubric");

    writeFileSync(join(dir, "scores.json"), JSON.stringify({ rubric_version: RUBRIC_VERSION, grader: "g", scores: [{ blind_id: "cand-0000beef", criteria: {}, notes: "" }] }));
    const invalid = harness({});
    expect(await runCli(["report", dir], invalid.deps)).toBe(1);
    expect(invalid.err.join("\n")).toContain("cand-0000beef");
    expect(existsSync(join(dir, "report.md"))).toBe(false);
  });
});

describe("eval CLI — usage", () => {
  it("rejects an unknown subcommand and a report without a run", async () => {
    expect(await runCli(["judge"], harness({}).deps)).toBe(2);
    expect(await runCli(["report"], harness({}).deps)).toBe(2);
  });

  it("prints help", async () => {
    const h = harness({});
    expect(await runCli(["--help"], h.deps)).toBe(0);
    expect(h.out.join("\n")).toContain("report <run>");
    expect(h.out.join("\n")).toContain("pool <run...>");
    expect(h.out.join("\n")).toContain("split-scores <pool> <run...>");
  });
});

describe("eval wiring", () => {
  it("exposes `npm run eval:interpretation` through tsx and keeps eval output and env files out of git", () => {
    expect((pkg.scripts as Record<string, string>)["eval:interpretation"]).toBe("tsx scripts/eval-interpretation.ts");
    const ignore = readFileSync(".gitignore", "utf8").split("\n");
    expect(ignore).toContain("evals/out/");
    expect(ignore.some((l) => l === ".env*" || l === ".env.eval.local")).toBe(true);
  });

  it("does not import openai, server-only or Next-bound modules from eval code (DESIGN §10, boundary R2/R8)", () => {
    const files = ["scripts/eval-interpretation.ts", ...readdirSync("scripts/eval").map((f) => `scripts/eval/${f}`)];
    const forbidden =
      /from ["'](?:openai|server-only|@\/lib\/config|@\/lib\/db|@\/lib\/http\/session|@\/modules\/ai\/provider-factory|@\/modules\/ai\/ai-api)["']/;
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      const valueImports = src.split("\n").filter((l) => /^import (?!type )/.test(l));
      expect(valueImports.filter((l) => forbidden.test(l)), f).toEqual([]);
    }
  });

  it("runs `--dry-run` through tsx outside Next, without OPENAI_API_KEY", () => {
    const env = { ...process.env };
    delete env.OPENAI_API_KEY;
    const res = spawnSync(process.execPath, ["--import", "tsx", "scripts/eval-interpretation.ts", "--dry-run"], {
      cwd: root,
      env,
      encoding: "utf8",
      timeout: 60_000,
    });
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout).toMatch(/dry run/i);
  }, 60_000);
});
