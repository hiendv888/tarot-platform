// Implements: FR-OPS-007, FR-READ-024
// Chấm blind gộp nhiều lần chạy (ví dụ prompt v3 và v5 chạy ở hai commit): `pool` gộp judge-input của các run dưới mã
// ẩn MỚI, không trùng, xáo trộn trong từng case bằng CSPRNG và chia N shard theo case (mọi ứng viên của một case nằm
// cùng shard để người chấm so cạnh nhau); `split-scores` tách điểm các shard về scores.json của từng run theo
// pool-map.json. Người chấm không thấy run, biến thể hay model. Hàm thuần — I/O nằm ở cli.ts.
import { randomInt as cryptoRandomInt } from "node:crypto";
import { z } from "zod";
import { EvalConfigError } from "./cases";
import { parseScores, RUBRIC_VERSION, RUBRICS, type RubricVersion, type ScoreEntry, type ScoresFile } from "./rubric";
import { defaultRandomId, type BlindMap, type JudgeInputRecord } from "./runner";
import { interpretationWordCount } from "./words";

export const POOL_MAP_FILE = "pool-map.json";
export const shardJudgeInputFile = (shard: number) => `judge-input-${shard}.jsonl`;
export const shardScoresFile = (shard: number) => `scores-${shard}.json`;
/** File điểm người chấm ghi trong thư mục pool. */
export const SHARD_SCORES_PATTERN = /^scores-.+\.json$/;

/** Dòng judge-input đọc từ file: run trước rubric-v2 không có `word_count`. */
export type JudgeInputLine = Omit<JudgeInputRecord, "word_count"> & { word_count?: number };

export type PoolRun = { runId: string; dir: string; judgeInput: JudgeInputLine[]; blindMap: BlindMap };

const poolCandidateSchema = z.object({
  run_id: z.string().min(1),
  blind_id: z.string().min(1),
  case_id: z.string().min(1),
  shard: z.number().int().positive(),
});

const poolMapSchema = z.object({
  pool_version: z.literal(1),
  rubric_version: z.enum(Object.keys(RUBRICS) as [RubricVersion, ...RubricVersion[]]),
  runs: z.array(z.object({ run_id: z.string().min(1), dir: z.string(), candidates: z.number().int().nonnegative() })).min(1),
  shards: z.array(
    z.object({
      judge_input: z.string().min(1),
      scores: z.string().min(1),
      case_ids: z.array(z.string()),
      candidates: z.number().int().nonnegative(),
    }),
  ),
  candidates: z.record(z.string(), poolCandidateSchema),
});

/** `pool-map.json`: mã ẩn của pool → run + mã ẩn gốc. Người chấm không mở file này. */
export type PoolMap = z.infer<typeof poolMapSchema>;

export function parsePoolMap(raw: unknown): PoolMap {
  const parsed = poolMapSchema.safeParse(raw);
  if (!parsed.success) {
    throw new EvalConfigError(parsed.error.issues.map((i) => `${POOL_MAP_FILE} ${i.path.map(String).join(".") || "(gốc)"}: ${i.message}`));
  }
  return parsed.data;
}

export type BuildPoolArgs = {
  runs: readonly PoolRun[];
  shards: number;
  randomId?: () => string;
  /** Số nguyên trong [0, max) — xáo thứ tự ứng viên trong một case. */
  randomInt?: (max: number) => number;
};

type Pooled = { run: PoolRun; line: JudgeInputLine };

export function buildPool({
  runs,
  shards,
  randomId = defaultRandomId,
  randomInt = (max) => cryptoRandomInt(max),
}: BuildPoolArgs): { shards: JudgeInputRecord[][]; poolMap: PoolMap } {
  const problems: string[] = [];
  if (!Number.isInteger(shards) || shards < 1) problems.push(`số shard phải là số nguyên ≥ 1 (đang là ${shards})`);

  const seenRuns = new Set<string>();
  const byCase = new Map<string, Pooled[]>();
  for (const run of runs) {
    if (seenRuns.has(run.runId)) {
      problems.push(`run ${run.runId}: truyền hai lần hoặc trùng run_id với run khác`);
      continue;
    }
    seenRuns.add(run.runId);
    for (const line of run.judgeInput) {
      const target = run.blindMap.candidates[line.blind_id];
      if (!target || target.case_id !== line.case.id) {
        problems.push(`run ${run.runId}: ${line.blind_id} trong judge-input.jsonl không khớp blind-map.json`);
        continue;
      }
      const group = byCase.get(line.case.id) ?? [];
      group.push({ run, line });
      byCase.set(line.case.id, group);
    }
  }
  if (byCase.size === 0) problems.push("không có ứng viên nào để chấm (judge-input.jsonl rỗng)");
  else if (shards > byCase.size) problems.push(`số shard (${shards}) lớn hơn số case (${byCase.size}): shard chia theo case`);
  if (problems.length > 0) throw new EvalConfigError(problems);

  // Fisher–Yates trong từng case: ứng viên của các run trộn lẫn, người chấm không suy ra run từ thứ tự.
  for (const group of byCase.values()) {
    for (let i = group.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [group[i], group[j]] = [group[j], group[i]];
    }
  }

  // Gán nguyên case vào shard đang ít ứng viên nhất (hoà thì shard đầu), giữ thứ tự case trong mỗi shard.
  const caseIdsByShard: string[][] = Array.from({ length: shards }, () => []);
  const loads = new Array<number>(shards).fill(0);
  for (const [caseId, group] of byCase) {
    const target = loads.indexOf(Math.min(...loads));
    caseIdsByShard[target].push(caseId);
    loads[target] += group.length;
  }

  const used = new Set<string>();
  const freshId = () => {
    for (;;) {
      const id = randomId();
      if (!used.has(id)) {
        used.add(id);
        return id;
      }
    }
  };

  const candidates: PoolMap["candidates"] = {};
  const shardRecords = caseIdsByShard.map((caseIds, index) =>
    caseIds.flatMap((caseId) =>
      (byCase.get(caseId) as Pooled[]).map(({ run, line }): JudgeInputRecord => {
        const poolId = freshId();
        candidates[poolId] = { run_id: run.runId, blind_id: line.blind_id, case_id: caseId, shard: index + 1 };
        return { blind_id: poolId, case: line.case, word_count: interpretationWordCount(line.output), output: line.output };
      }),
    ),
  );

  return {
    shards: shardRecords,
    poolMap: {
      pool_version: 1,
      rubric_version: RUBRIC_VERSION,
      runs: runs.map((r) => ({ run_id: r.runId, dir: r.dir, candidates: r.judgeInput.length })),
      shards: caseIdsByShard.map((caseIds, index) => ({
        judge_input: shardJudgeInputFile(index + 1),
        scores: shardScoresFile(index + 1),
        case_ids: caseIds,
        candidates: loads[index],
      })),
      candidates,
    },
  };
}

export type ScoreFileInput = { name: string; raw: unknown };

export type RunScores = { run_id: string; dir: string; scores: ScoresFile; scored: number; total: number };

/**
 * Tách điểm các shard về từng run: mã ẩn của pool → mã ẩn gốc trong blind-map của run. Mọi file phải đúng schema
 * rubric (cùng một version), mã ẩn có trong pool-map và mỗi ứng viên chỉ được chấm một lần trên toàn pool. Ứng viên
 * chưa chấm không phải lỗi — đếm trong `scored/total`.
 */
export function splitPoolScores(poolMap: PoolMap, files: readonly ScoreFileInput[]): RunScores[] {
  const problems: string[] = [];
  if (files.length === 0) problems.push(`không có file điểm (${poolMap.shards.map((s) => s.scores).join(", ")})`);
  const poolIds = new Set(Object.keys(poolMap.candidates));
  const parsed: { name: string; scores: ScoresFile }[] = [];
  for (const file of files) {
    try {
      parsed.push({ name: file.name, scores: parseScores(file.raw, poolIds, POOL_MAP_FILE) });
    } catch (error) {
      if (!(error instanceof EvalConfigError)) throw error;
      problems.push(...error.problems.map((p) => `${file.name}: ${p}`));
    }
  }

  const versions = new Set(parsed.map((p) => p.scores.rubric_version));
  if (versions.size > 1) {
    problems.push(`các file điểm chấm theo rubric khác nhau: ${parsed.map((p) => `${p.name} ${p.scores.rubric_version}`).join(", ")}`);
  }
  const scoredIn = new Map<string, string>();
  for (const { name, scores } of parsed) {
    for (const entry of scores.scores) {
      const previous = scoredIn.get(entry.blind_id);
      if (previous !== undefined) problems.push(`${entry.blind_id}: chấm hai lần (${previous}, ${name})`);
      scoredIn.set(entry.blind_id, name);
    }
  }
  if (problems.length > 0) throw new EvalConfigError(problems);

  const rubricVersion = parsed[0].scores.rubric_version;
  const grader = [...new Set(parsed.map((p) => p.scores.grader.trim()))].join(", ");
  return poolMap.runs.map((run) => {
    const entries: ScoreEntry[] = parsed.flatMap(({ scores }) =>
      scores.scores.flatMap((entry) => {
        const target = poolMap.candidates[entry.blind_id];
        return target.run_id === run.run_id ? [{ blind_id: target.blind_id, criteria: entry.criteria, notes: entry.notes }] : [];
      }),
    );
    const total = Object.values(poolMap.candidates).filter((c) => c.run_id === run.run_id).length;
    return {
      run_id: run.run_id,
      dir: run.dir,
      scores: { rubric_version: rubricVersion, grader, scores: entries },
      scored: entries.length,
      total,
    };
  });
}
