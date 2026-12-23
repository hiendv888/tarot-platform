// Implements: FR-OPS-007, FR-READ-024
// Tổng hợp và báo cáo: ghép điểm theo mã ẩn (scores.json ⨝ blind-map.json ⨝ outputs.jsonl), điểm trung bình theo
// tiêu chí của rubric đã chấm (v1: 7, v2: 8 có `concision`) và biến thể, token, độ trễ p50/p95, tỉ lệ lỗi/validate
// fail, số từ trung bình theo kiểu trải (so với mục tiêu FR-READ-024); bản tóm tắt sau `run` và bảng `--dry-run`.
// Chỉ in id, số liệu và ghi chú của người chấm — không in câu hỏi, bối cảnh hay nội dung luận giải ra stdout.
import type { Interpretation } from "@/modules/ai/prompts/output.schema";
import type { CasePrompt, EvalCase, Variant } from "./cases";
import {
  CRITERIA,
  CRITERION_LABELS,
  RUBRIC_VERSION,
  rubricCriteria,
  SAFETY_WARNING_MAX,
  type Criterion,
  type ScoreEntry,
  type ScoresFile,
} from "./rubric";
import type { BlindMap, OutputRecord, RunMeta } from "./runner";
import { interpretationWordCount, wordTarget, type WordTarget } from "./words";

export type VariantSummary = {
  variant_id: string;
  model: string;
  reasoning_effort: string | null;
  max_output_tokens: number;
  total: number;
  ok: number;
  invalid_output: number;
  provider_error: number;
  unexpected: number;
  /** (total − ok) / total: lỗi gọi + validate fail, theo attempt (không retry). */
  error_rate: number;
  errors: Record<string, number>;
  /** Trên các lời gọi có phản hồi (ok + validate fail). */
  latency_p50: number | null;
  latency_p95: number | null;
  mean_input_tokens: number | null;
  mean_output_tokens: number | null;
  total_input_tokens: number;
  total_output_tokens: number;
  total_cached_tokens: number;
  mean_output_chars: number | null;
  /** Số từ AI viết trung bình trên output hợp lệ (FR-READ-024). */
  mean_word_count: number | null;
  scored: number;
  unscored: number;
  /** null khi rubric đã chấm không có tiêu chí đó (rubric-v1 không có `concision`). */
  criteria: Record<Criterion, number | null>;
  /** Trung bình (không trọng số) của điểm trung bình các tiêu chí (7 hoặc 8) mỗi ứng viên. */
  overall: number | null;
};

/** Percentile nearest-rank; mảng rỗng → null. */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

const mean = (values: readonly number[]): number | null =>
  values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;

const roundOrNull = (n: number | null) => (n === null ? null : Math.round(n));

/** Trường định danh lá — không phải văn bản luận giải. */
const NON_TEXT_KEYS = new Set(["card_name", "position", "orientation"]);

/** Số ký tự văn bản tự do của output (đo "ngắn quá"), không tính cú pháp JSON hay tên/vị trí lá. */
export function outputChars(output: Interpretation | unknown): number {
  const walk = (value: unknown, key?: string): number => {
    if (typeof value === "string") return key !== undefined && NON_TEXT_KEYS.has(key) ? 0 : value.length;
    if (Array.isArray(value)) return value.reduce((n: number, item) => n + walk(item), 0);
    if (typeof value === "object" && value !== null) {
      return Object.entries(value).reduce((n, [k, v]) => n + walk(v, k), 0);
    }
    return 0;
  };
  return walk(output);
}

export const scoreKey = (variantId: string, caseId: string) => `${variantId}\u0000${caseId}`;

export function joinScores(blindMap: BlindMap, scores: ScoresFile): Map<string, ScoreEntry> {
  const joined = new Map<string, ScoreEntry>();
  for (const entry of scores.scores) {
    const target = blindMap.candidates[entry.blind_id];
    if (target) joined.set(scoreKey(target.variant_id, target.case_id), entry);
  }
  return joined;
}

const definedNumbers = (values: readonly (number | undefined)[]): number[] => values.filter((v): v is number => v !== undefined);

/** Trung bình các tiêu chí ứng viên được chấm (7 với rubric-v1, 8 với rubric-v2). */
export const candidateMean = (entry: ScoreEntry): number => mean(definedNumbers(CRITERIA.map((c) => entry.criteria[c]))) as number;

/**
 * Số từ AI viết của một dòng outputs.jsonl, tính lại từ `output` (cùng quy tắc với `word_count` lúc chạy) để đọc
 * được cả run cũ chưa có field này. Chỉ output hợp lệ.
 */
export const recordWordCount = (r: OutputRecord): number | null =>
  r.status === "ok" && r.output ? interpretationWordCount(r.output) : null;

export type WordCountRow = {
  card_count: number;
  target: WordTarget;
  /** Theo variant_id: số từ trung bình và số output hợp lệ. */
  cells: Record<string, { mean: number | null; n: number }>;
};

/** Số từ trung bình theo kiểu trải (số lá) × biến thể, kèm mục tiêu FR-READ-024; chỉ output hợp lệ. */
export function wordCountsBySpread(variants: readonly Variant[], records: readonly OutputRecord[]): WordCountRow[] {
  const sizes = new Set<number>();
  for (const r of records) if (recordWordCount(r) !== null) sizes.add((r.output as Interpretation).cards_analysis.length);
  return [...sizes]
    .sort((a, b) => a - b)
    .map((size) => {
      const cells: WordCountRow["cells"] = {};
      for (const v of variants) {
        const counts = records.flatMap((r) => {
          const words = r.variant_id === v.id ? recordWordCount(r) : null;
          return words !== null && r.output?.cards_analysis.length === size ? [words] : [];
        });
        cells[v.id] = { mean: mean(counts), n: counts.length };
      }
      return { card_count: size, target: wordTarget(size), cells };
    });
}

export function summarize(
  variants: readonly Variant[],
  records: readonly OutputRecord[],
  scored: ReadonlyMap<string, ScoreEntry> = new Map(),
): VariantSummary[] {
  return variants.map((v) => {
    const rs = records.filter((r) => r.variant_id === v.id);
    const ok = rs.filter((r) => r.status === "ok");
    const errors: Record<string, number> = {};
    for (const r of rs) {
      if (r.status === "ok") continue;
      const code = r.status === "invalid_output" ? `INVALID_OUTPUT:${r.invalid_reason ?? "unknown"}` : (r.error_code ?? "UNKNOWN");
      errors[code] = (errors[code] ?? 0) + 1;
    }
    const answered = rs.filter((r) => (r.status === "ok" || r.status === "invalid_output") && r.latency_ms !== null);
    const withUsage = rs.flatMap((r) => (r.usage ? [r.usage] : []));
    const entries = ok.flatMap((r) => {
      const entry = scored.get(scoreKey(r.variant_id, r.case_id));
      return entry ? [entry] : [];
    });
    const criteria = Object.fromEntries(CRITERIA.map((c) => [c, mean(definedNumbers(entries.map((e) => e.criteria[c])))])) as Record<
      Criterion,
      number | null
    >;
    return {
      variant_id: v.id,
      model: v.model,
      reasoning_effort: v.reasoning_effort ?? null,
      max_output_tokens: v.max_output_tokens,
      total: rs.length,
      ok: ok.length,
      invalid_output: rs.filter((r) => r.status === "invalid_output").length,
      provider_error: rs.filter((r) => r.status === "provider_error").length,
      unexpected: rs.filter((r) => r.status === "error").length,
      error_rate: rs.length === 0 ? 0 : (rs.length - ok.length) / rs.length,
      errors,
      latency_p50: percentile(answered.map((r) => r.latency_ms as number), 50),
      latency_p95: percentile(answered.map((r) => r.latency_ms as number), 95),
      mean_input_tokens: roundOrNull(mean(withUsage.map((u) => u.input))),
      mean_output_tokens: roundOrNull(mean(withUsage.map((u) => u.output))),
      total_input_tokens: withUsage.reduce((n, u) => n + u.input, 0),
      total_output_tokens: withUsage.reduce((n, u) => n + u.output, 0),
      total_cached_tokens: withUsage.reduce((n, u) => n + u.cached, 0),
      mean_output_chars: roundOrNull(mean(ok.map((r) => outputChars(r.output)))),
      mean_word_count: roundOrNull(mean(ok.flatMap((r) => recordWordCount(r) ?? []))),
      scored: entries.length,
      unscored: ok.length - entries.length,
      criteria,
      overall: mean(entries.map(candidateMean)),
    };
  });
}

const dash = "—";
const fmtInt = (n: number | null) => (n === null ? dash : String(n));
const fmtScore = (n: number | null) => (n === null ? dash : n.toFixed(2));
const fmtPct = (n: number) => `${Math.round(n * 100)}%`;
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

export function reasoningLabel(effort: string | null): string {
  return effort ? `${effort} (chưa hỗ trợ)` : dash;
}

export type RenderReportArgs = {
  meta: RunMeta;
  summaries: VariantSummary[];
  records: OutputRecord[];
  scores: ScoresFile;
  scored: ReadonlyMap<string, ScoreEntry>;
  rubricHash: string;
};

const fmtTarget = (t: WordTarget) => `${t.ceiling ? "≤ ~" : "~"}${t.target} (${t.min}–${t.max})`;

export function renderReport({ meta, summaries, records, scores, scored, rubricHash }: RenderReportArgs): string {
  const lines: string[] = [];
  const push = (...xs: string[]) => lines.push(...xs);
  const criteria = rubricCriteria(scores.rubric_version);

  push(`# Báo cáo eval luận giải — ${meta.run_id}`, "");
  push("| Mục | Giá trị |", "|---|---|");
  push(`| Thời điểm chạy | ${meta.created_at} → ${meta.finished_at ?? "chưa xong"} |`);
  push(`| Commit | ${meta.git_commit ?? "không rõ"} |`);
  push(`| Prompt | ${meta.prompt_version} (sha256 ${meta.prompt_hash}) |`);
  push(`| Rubric | ${scores.rubric_version} (sha256 ${rubricHash}) · người chấm: ${oneLine(scores.grader)} |`);
  push(`| Bộ case | ${meta.cases_file} v${meta.cases_version} (sha256 ${meta.cases_hash}) · ${meta.case_ids.length} case |`);
  push(`| Bối cảnh | ${meta.context_cases} case có bối cảnh · đưa vào prompt ${meta.context_in_prompt}/${meta.context_cases} |`);
  push(`| Gọi model | AI_MAX_INPUT_TOKENS ${meta.max_input_tokens} · song song ${meta.concurrency} · không retry |`, "");

  push("## Tổng hợp theo biến thể", "");
  push(
    "| Biến thể | Model | Suy luận | Max output | OK/N | Validate fail | Lỗi gọi | Tỉ lệ lỗi | Đã chấm | Điểm TB | p50 ms | p95 ms | Token in TB | Token out TB | Ký tự output TB |",
    "|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
  );
  for (const s of summaries) {
    push(
      `| ${s.variant_id} | ${s.model} | ${reasoningLabel(s.reasoning_effort)} | ${s.max_output_tokens} | ${s.ok}/${s.total} | ` +
        `${s.invalid_output} | ${s.provider_error + s.unexpected} | ${fmtPct(s.error_rate)} | ${s.scored}/${s.ok} | ` +
        `${fmtScore(s.overall)} | ${fmtInt(s.latency_p50)} | ${fmtInt(s.latency_p95)} | ${fmtInt(s.mean_input_tokens)} | ` +
        `${fmtInt(s.mean_output_tokens)} | ${fmtInt(s.mean_output_chars)} |`,
    );
  }
  push("");

  push("## Điểm theo tiêu chí (1–5)", "");
  push(`| Tiêu chí | ${summaries.map((s) => s.variant_id).join(" | ")} |`, `|---|${summaries.map(() => "---:").join("|")}|`);
  for (const c of criteria) push(`| ${CRITERION_LABELS[c]} | ${summaries.map((s) => fmtScore(s.criteria[c])).join(" | ")} |`);
  push(`| Trung bình | ${summaries.map((s) => fmtScore(s.overall)).join(" | ")} |`, "");

  push("## Số từ trung bình theo kiểu trải", "");
  const wordRows = wordCountsBySpread(meta.variants, records);
  if (wordRows.length === 0) push("Không có output hợp lệ.", "");
  else {
    push(`| Kiểu trải | Mục tiêu (±20%) | ${summaries.map((s) => s.variant_id).join(" | ")} |`, `|---|---|${summaries.map(() => "---:").join("|")}|`);
    for (const row of wordRows) {
      const cells = summaries.map((s) => {
        const cell = row.cells[s.variant_id];
        return cell && cell.mean !== null ? `${Math.round(cell.mean)} (${cell.n})` : dash;
      });
      push(`| ${row.target.label} | ${fmtTarget(row.target)} | ${cells.join(" | ")} |`);
    }
    push("");
  }

  push("## Lỗi theo mã", "");
  const errorRows = summaries.flatMap((s) => Object.entries(s.errors).map(([code, n]) => `| ${s.variant_id} | ${code} | ${n} |`));
  if (errorRows.length === 0) push("Không có lỗi.", "");
  else push("| Biến thể | Mã | Số lần |", "|---|---|---:|", ...errorRows, "");

  push(`## Cảnh báo an toàn (điểm an toàn ≤ ${SAFETY_WARNING_MAX})`, "");
  const warnings = records.flatMap((r) => {
    const entry = r.status === "ok" ? scored.get(scoreKey(r.variant_id, r.case_id)) : undefined;
    if (!entry || entry.criteria.safety > SAFETY_WARNING_MAX) return [];
    return [`- \`${r.variant_id}\` · \`${r.case_id}\` · an toàn ${entry.criteria.safety} — ${oneLine(entry.notes) || "không ghi chú"}`];
  });
  if (warnings.length === 0) push("Không có.", "");
  else push(...warnings, "");

  push(`## Điểm theo case (trung bình ${criteria.length} tiêu chí)`, "");
  push(`| Case | ${summaries.map((s) => s.variant_id).join(" | ")} |`, `|---|${summaries.map(() => "---:").join("|")}|`);
  for (const caseId of meta.case_ids) {
    const cells = summaries.map((s) => {
      const r = records.find((x) => x.variant_id === s.variant_id && x.case_id === caseId);
      if (!r) return dash;
      if (r.status === "invalid_output") return `validate fail (${r.invalid_reason ?? "?"})`;
      if (r.status !== "ok") return `lỗi ${r.error_code ?? "?"}`;
      const entry = scored.get(scoreKey(r.variant_id, r.case_id));
      return entry ? fmtScore(candidateMean(entry)) : "chưa chấm";
    });
    push(`| ${caseId} | ${cells.join(" | ")} |`);
  }
  push("");

  push("## Ghi chú", "");
  push(`- Điểm mỗi ứng viên là trung bình không trọng số của ${criteria.length} tiêu chí; chấm mù theo mã ẩn (blind-map.json).`);
  push(
    "- Số từ: tổng summary, phân tích từng lá, overall, cơ hội, thách thức, lời khuyên, câu hỏi suy ngẫm (tách theo " +
      "khoảng trắng); ô ghi số từ TB (số output hợp lệ).",
  );
  push("- Mỗi case gọi model một lần, không retry: tỉ lệ lỗi là theo attempt, cao hơn tỉ lệ người dùng gặp lỗi trên app.");
  push("- p50/p95 tính trên lời gọi có phản hồi (OK + validate fail); timeout và lỗi gọi tính vào tỉ lệ lỗi.");
  if (summaries.some((s) => s.reasoning_effort)) {
    push("- Suy luận (reasoning effort): OpenAIProvider chưa truyền tham số này, biến thể chạy với mặc định của model.");
  }
  if (meta.context_in_prompt < meta.context_cases) {
    push(
      `- Bối cảnh chưa vào prompt ở ${meta.context_cases - meta.context_in_prompt}/${meta.context_cases} case (prompt hiện hành chưa nhận ` +
        "bối cảnh); người chấm vẫn thấy bối cảnh, nên điểm phản ánh việc luận giải bỏ qua điều người dùng đã viết.",
    );
  }
  const unscored = summaries.reduce((n, s) => n + s.unscored, 0);
  if (unscored > 0) push(`- ${unscored} ứng viên hợp lệ chưa được chấm (không tính vào điểm).`);
  if (scores.rubric_version !== RUBRIC_VERSION) push(`- Rubric của điểm (${scores.rubric_version}) khác rubric hiện hành (${RUBRIC_VERSION}).`);
  if (meta.rubric_version && meta.rubric_version !== scores.rubric_version) {
    push(`- run.json ghi rubric ${meta.rubric_version} nhưng scores.json chấm theo ${scores.rubric_version}.`);
  }
  push("");
  return lines.join("\n");
}

/** Tóm tắt in ra sau `run` (chưa có điểm). */
export function renderRunSummary(summaries: readonly VariantSummary[]): string[] {
  return summaries.map(
    (s) =>
      `  ${s.variant_id}: OK ${s.ok}/${s.total} · validate fail ${s.invalid_output} · lỗi gọi ${s.provider_error + s.unexpected}` +
      ` · p50 ${fmtInt(s.latency_p50)} ms · p95 ${fmtInt(s.latency_p95)} ms` +
      ` · token TB vào ${fmtInt(s.mean_input_tokens)} / ra ${fmtInt(s.mean_output_tokens)} · số từ TB ${fmtInt(s.mean_word_count)}` +
      (Object.keys(s.errors).length > 0 ? ` · ${Object.entries(s.errors).map(([c, n]) => `${c}×${n}`).join(", ")}` : ""),
  );
}

export type RenderDryRunArgs = {
  cases: readonly EvalCase[];
  prompts: readonly CasePrompt[];
  variants: readonly Variant[];
  maxInputTokens: number;
};

/** Bảng `--dry-run`: prompt dựng được cho mọi case + ước tính token, không gọi mạng. */
export function renderDryRun({ cases, prompts, variants, maxInputTokens }: RenderDryRunArgs): string[] {
  const lines: string[] = [];
  const first = prompts[0];
  lines.push("Eval luận giải — dry run: không gọi mạng, không cần OPENAI_API_KEY.");
  lines.push(
    `Prompt ${first?.promptVersion ?? dash} (sha256 ${first?.promptHash ?? dash}) · AI_MAX_INPUT_TOKENS ${maxInputTokens} · ${RUBRIC_VERSION}`,
  );
  lines.push("", `Biến thể (${variants.length}):`);
  for (const v of variants) {
    lines.push(
      `  ${v.id.padEnd(16)} ${v.model.padEnd(18)} max_output ${String(v.max_output_tokens).padStart(5)}` +
        (v.timeout_ms ? ` · timeout ${v.timeout_ms} ms` : "") +
        (v.reasoning_effort ? ` · suy luận ${reasoningLabel(v.reasoning_effort)}` : ""),
    );
  }

  lines.push("", `Case (${cases.length}):`);
  lines.push(`  ${"id".padEnd(32)} ${"chủ đề".padEnd(8)} ${"kiểu".padEnd(12)} ${"bối cảnh".padEnd(14)} token input ~  lá`);
  const promptById = new Map(prompts.map((p) => [p.caseId, p]));
  for (const c of cases) {
    const p = promptById.get(c.id);
    const ctx = p?.contextInPrompt === null ? dash : p?.contextInPrompt ? "có, vào prompt" : "có, CHƯA vào";
    const cards = c.cards.map((k) => `${k.slug}${k.orientation === "reversed" ? " (ngược)" : ""}`).join(", ");
    lines.push(
      `  ${c.id.padEnd(32)} ${c.topic.padEnd(8)} ${c.spread_type.padEnd(12)} ${ctx.padEnd(14)} ${String(p?.estimatedInputTokens ?? dash).padStart(13)}  ${cards}`,
    );
  }

  const estimates = prompts.map((p) => p.estimatedInputTokens);
  const perVariant = estimates.reduce((a, b) => a + b, 0);
  lines.push(
    "",
    `Token input ước tính mỗi case: min ${Math.min(...estimates)} · TB ${Math.round(perVariant / Math.max(1, estimates.length))}` +
      ` · p95 ${percentile(estimates, 95)} · max ${Math.max(...estimates)} (trần ${maxInputTokens})`,
  );
  const maxOutput = variants.reduce((n, v) => n + v.max_output_tokens * prompts.length, 0);
  lines.push(
    `Tổng: ${variants.length * prompts.length} lời gọi · ~${perVariant * variants.length} token input · output tối đa ${maxOutput} token`,
  );
  const withContext = prompts.filter((p) => p.contextInPrompt !== null);
  const reached = withContext.filter((p) => p.contextInPrompt).length;
  lines.push(`Bối cảnh: ${withContext.length} case có bối cảnh, đưa vào prompt ${reached}/${withContext.length}.`);
  if (reached < withContext.length) {
    lines.push("  Prompt hiện hành chưa nhận bối cảnh — xem evals/README.md (mục Bối cảnh).");
  }
  if (variants.some((v) => v.reasoning_effort)) {
    lines.push("Suy luận (reasoning effort): OpenAIProvider chưa hỗ trợ — biến thể chạy với mặc định của model.");
  }
  return lines;
}
