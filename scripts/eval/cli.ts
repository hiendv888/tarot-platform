// Implements: FR-OPS-007
// CLI eval luận giải (chạy bằng tsx, ngoài vitest/Next, không chạy trong CI):
//   run [--dry-run] [--cases a,b] [--variants x,y] [--cases-file p] [--variants-file p] [--out dir] [--concurrency n]
//       gọi model ứng viên → outputs.jsonl, judge-input.jsonl (mù), blind-map.json, run.json trong evals/out/<run>/.
//   report <run>
//       ghép scores.json (người chấm ghi theo rubric) với blind-map + outputs → report.md.
// Key chỉ đọc từ env OPENAI_API_KEY, không bao giờ in hay ghi ra file (R10). Thiếu key → thoát, không gọi gì.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { AIProvider } from "@/modules/ai/provider";
import {
  buildCasePrompts,
  DEFAULT_MAX_INPUT_TOKENS,
  EvalConfigError,
  parseCasesFile,
  parseVariants,
  selectByIds,
  shortHash,
} from "./cases";
import { joinScores, renderDryRun, renderReport, renderRunSummary, summarize } from "./report";
import { parseScores, RUBRIC_PATH, RUBRIC_VERSION } from "./rubric";
import { buildBlindSet, runAll, type BlindMap, type OutputRecord, type RunMeta } from "./runner";

export type CliIo = { out: (line: string) => void; err: (line: string) => void };

export type CliDeps = {
  /** Repo root: đường dẫn mặc định (evals/…) tính từ đây. */
  root: string;
  env: Readonly<Record<string, string | undefined>>;
  io: CliIo;
  /** Provider thật (OpenAIProvider) ở entry; FakeProvider trong test. */
  createProvider: (apiKey: string, model: string) => AIProvider;
  now?: () => Date;
  gitCommit?: () => string | null;
  randomId?: () => string;
  randomInt?: (max: number) => number;
};

export const CASES_FILE = "evals/interpretation/cases.json";
export const VARIANTS_FILE = "evals/interpretation/variants.json";
export const OUT_ROOT = "evals/out";
const DEFAULT_CONCURRENCY = 2;
const GIT_TIMEOUT_MS = 5_000;

const FILES = {
  meta: "run.json",
  outputs: "outputs.jsonl",
  judgeInput: "judge-input.jsonl",
  blindMap: "blind-map.json",
  scores: "scores.json",
  report: "report.md",
} as const;

const HELP = [
  "Eval luận giải tarot (FR-OPS-007) — gọi model thật, chạy tay, không chạy trong CI.",
  "",
  "  npm run eval:interpretation -- run [--dry-run] [--cases a,b] [--variants x,y] [--out dir] [--concurrency n]",
  "                                     [--cases-file path] [--variants-file path]",
  "  npm run eval:interpretation -- report <run>",
  "",
  "run     Gọi model ứng viên cho mọi biến thể × case, kiểm output bằng validator của app, ghi",
  "        evals/out/<run>/{run.json, outputs.jsonl, judge-input.jsonl, blind-map.json}. Không có subcommand = run.",
  "        --dry-run: dựng prompt cho mọi case và in ước tính token; không cần key, không gọi mạng, không ghi file.",
  `report <run>  Đọc scores.json (chấm theo ${RUBRIC_PATH}) và ghi report.md. <run> là tên thư mục trong`,
  "        evals/out hoặc đường dẫn thư mục.",
  "",
  "Key: OPENAI_API_KEY từ env, ví dụ node --env-file=.env.eval.local --import tsx scripts/eval-interpretation.ts run",
];

class UsageError extends Error {}

const csv = (value: string | undefined) =>
  value
    ?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);

function parseJson(text: string, path: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) throw new EvalConfigError([`${path}: JSON không hợp lệ`]);
    throw error;
  }
}

const readJson = (path: string): unknown => parseJson(readFileSync(path, "utf8"), path);

function readJsonl<T>(path: string): T[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => parseJson(line, path) as T);
}

const jsonl = (rows: readonly unknown[]) => rows.map((r) => `${JSON.stringify(r)}\n`).join("");

function defaultGitCommit(root: string): string | null {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: root,
      encoding: "utf8",
      timeout: GIT_TIMEOUT_MS,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null; // không phải git checkout: run.json ghi commit "không rõ"
  }
}

const runIdFrom = (now: Date) => now.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);

function positiveInt(value: string | undefined, name: string, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new UsageError(`${name} phải là số nguyên dương`);
  return n;
}

async function commandRun(argv: string[], deps: CliDeps): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    allowPositionals: false,
    options: {
      "dry-run": { type: "boolean", default: false },
      cases: { type: "string" },
      variants: { type: "string" },
      "cases-file": { type: "string" },
      "variants-file": { type: "string" },
      out: { type: "string" },
      concurrency: { type: "string" },
    },
  });
  const { root, io } = deps;
  const casesPath = resolve(root, values["cases-file"] ?? CASES_FILE);
  const variantsPath = resolve(root, values["variants-file"] ?? VARIANTS_FILE);
  const maxInputTokens = positiveInt(deps.env.AI_MAX_INPUT_TOKENS, "AI_MAX_INPUT_TOKENS", DEFAULT_MAX_INPUT_TOKENS);
  const concurrency = positiveInt(values.concurrency, "--concurrency", DEFAULT_CONCURRENCY);

  const casesRaw = readFileSync(casesPath, "utf8");
  const casesFile = parseCasesFile(parseJson(casesRaw, casesPath));
  const cases = selectByIds(casesFile.cases, csv(values.cases), "case");
  const variants = selectByIds(parseVariants(readJson(variantsPath)), csv(values.variants), "variant");
  const prompts = buildCasePrompts(cases, maxInputTokens);

  if (values["dry-run"]) {
    for (const line of renderDryRun({ cases, prompts, variants, maxInputTokens })) io.out(line);
    return 0;
  }

  const apiKey = deps.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    io.err("eval: thiếu OPENAI_API_KEY — không gọi model nào.");
    io.err("  Đặt key trong file env không commit (ví dụ .env.eval.local, đã nằm trong .gitignore) rồi chạy:");
    io.err("  node --env-file=.env.eval.local --import tsx scripts/eval-interpretation.ts run");
    io.err("  Kiểm tra trước không cần key: npm run eval:interpretation -- run --dry-run");
    return 2;
  }

  const now = deps.now ?? (() => new Date());
  const started = now();
  const runId = runIdFrom(started);
  const dir = values.out ? resolve(root, values.out) : join(root, OUT_ROOT, runId);
  if (existsSync(dir)) {
    io.err(`eval: ${dir} đã tồn tại — không ghi đè lần chạy cũ.`);
    return 1;
  }
  mkdirSync(dirname(dir), { recursive: true });
  mkdirSync(dir);

  const meta: RunMeta = {
    run_id: runId,
    created_at: started.toISOString(),
    finished_at: null,
    git_commit: (deps.gitCommit ?? (() => defaultGitCommit(root)))(),
    prompt_version: prompts[0].promptVersion,
    prompt_hash: prompts[0].promptHash,
    max_input_tokens: maxInputTokens,
    cases_file: values["cases-file"] ?? CASES_FILE,
    cases_version: casesFile.version,
    cases_hash: shortHash(casesRaw),
    case_ids: cases.map((c) => c.id),
    variants,
    concurrency,
    context_cases: prompts.filter((p) => p.contextInPrompt !== null).length,
    context_in_prompt: prompts.filter((p) => p.contextInPrompt === true).length,
    retry: "none",
  };
  const writeMeta = () => writeFileSync(join(dir, FILES.meta), `${JSON.stringify(meta, null, 2)}\n`);
  writeMeta();

  io.out(`eval ${runId}: ${variants.length} biến thể × ${cases.length} case → ${dir}`);
  let done = 0;
  const total = variants.length * cases.length;
  const records = await runAll({
    runId,
    variants,
    prompts,
    providerFor: (v) => deps.createProvider(apiKey, v.model),
    concurrency,
    onRecord: (r) => {
      appendFileSync(join(dir, FILES.outputs), `${JSON.stringify(r)}\n`);
      done += 1;
      io.out(`  [${done}/${total}] ${r.variant_id} · ${r.case_id} · ${r.status}${r.error_code ? ` ${r.error_code}` : ""}`);
    },
  });

  const { judgeInput, blindMap } = buildBlindSet({
    runId,
    cases,
    prompts,
    records,
    randomId: deps.randomId,
    randomInt: deps.randomInt,
  });
  writeFileSync(join(dir, FILES.judgeInput), jsonl(judgeInput));
  writeFileSync(join(dir, FILES.blindMap), `${JSON.stringify(blindMap, null, 2)}\n`);
  meta.finished_at = now().toISOString();
  writeMeta();

  for (const line of ["", "Kết quả (chưa chấm):", ...renderRunSummary(summarize(variants, records)), ""]) io.out(line);
  io.out(`Bước tiếp: người chấm đọc ${RUBRIC_PATH} (${RUBRIC_VERSION}) và ${join(dir, FILES.judgeInput)},`);
  io.out(`  ghi ${join(dir, FILES.scores)}, rồi chạy: npm run eval:interpretation -- report ${values.out ? dir : runId}`);
  return 0;
}

function resolveRunDir(root: string, run: string): string {
  return isAbsolute(run) || run.includes("/") || run.includes("\\") ? resolve(root, run) : join(root, OUT_ROOT, run);
}

async function commandReport(argv: string[], deps: CliDeps): Promise<number> {
  const { positionals } = parseArgs({ args: argv, allowPositionals: true, options: {} });
  if (positionals.length !== 1) throw new UsageError("report cần đúng một <run>");
  const { root, io } = deps;
  const dir = resolveRunDir(root, positionals[0]);
  for (const f of [FILES.meta, FILES.outputs, FILES.blindMap]) {
    if (!existsSync(join(dir, f))) {
      io.err(`eval: thiếu ${join(dir, f)} — <run> phải là thư mục do lệnh run tạo.`);
      return 1;
    }
  }
  const scoresPath = join(dir, FILES.scores);
  if (!existsSync(scoresPath)) {
    io.err(`eval: chưa có ${scoresPath}.`);
    io.err(`  Chấm ${join(dir, FILES.judgeInput)} theo rubric ${RUBRIC_PATH} và ghi scores.json theo schema trong rubric.`);
    return 1;
  }

  const meta = readJson(join(dir, FILES.meta)) as RunMeta;
  const records = readJsonl<OutputRecord>(join(dir, FILES.outputs));
  const blindMap = readJson(join(dir, FILES.blindMap)) as BlindMap;
  const scores = parseScores(readJson(scoresPath), new Set(Object.keys(blindMap.candidates)));
  const scored = joinScores(blindMap, scores);
  const rubricHash = shortHash(readFileSync(resolve(root, RUBRIC_PATH), "utf8"));
  const summaries = summarize(meta.variants, records, scored);

  const reportPath = join(dir, FILES.report);
  writeFileSync(reportPath, renderReport({ meta, summaries, records, scores, scored, rubricHash }));
  io.out(`eval: đã ghi ${reportPath}`);
  return 0;
}

/** Trả exit code: 0 xong, 1 dữ liệu/cấu hình sai, 2 sai cách dùng hoặc thiếu key. */
export async function runCli(argv: string[], deps: CliDeps): Promise<number> {
  const [first, ...rest] = argv;
  try {
    if (first === "--help" || first === "-h" || first === "help") {
      for (const line of HELP) deps.io.out(line);
      return 0;
    }
    if (first === undefined || first.startsWith("-")) return await commandRun(argv, deps);
    if (first === "run") return await commandRun(rest, deps);
    if (first === "report") return await commandReport(rest, deps);
    throw new UsageError(`không có lệnh "${first}"`);
  } catch (error) {
    if (error instanceof EvalConfigError) {
      deps.io.err("eval: cấu hình/dữ liệu eval không hợp lệ:");
      for (const p of error.problems) deps.io.err(`  - ${p}`);
      return 1;
    }
    if (error instanceof UsageError || (error instanceof TypeError && "code" in error && String(error.code).startsWith("ERR_PARSE_ARGS"))) {
      deps.io.err(`eval: ${error.message}`);
      deps.io.err("  Xem: npm run eval:interpretation -- --help");
      return 2;
    }
    throw error;
  }
}
