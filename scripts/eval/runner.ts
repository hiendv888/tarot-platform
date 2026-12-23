// Implements: FR-OPS-007, FR-READ-024
// Gọi model ứng viên cho từng (biến thể × case) qua AIProvider và kiểm output bằng đúng validator của app
// (validateInterpretation — output không qua được thì app cũng không lưu, R7). Mỗi case một attempt, không retry:
// tỉ lệ lỗi là tỉ lệ theo attempt. Sau đó dựng judge-input mù: chỉ output hợp lệ, gắn mã ẩn `cand-xxxxxxxx`,
// không mang tên biến thể/model; bản đồ mã ẩn ghi riêng vào blind-map.json. Mỗi output hợp lệ mang `word_count`
// (tổng số từ AI viết, FR-READ-024) ở cả outputs.jsonl và judge-input.jsonl, nằm ngoài `output`.
import { randomBytes, randomInt as cryptoRandomInt } from "node:crypto";
import { InvalidOutputError, validateInterpretation } from "@/modules/ai/output-validator";
import { isProviderError, type AIProvider, type ProviderResult } from "@/modules/ai/provider";
import { TOPIC_LABELS } from "@/modules/ai/prompts/interpretation.prompt";
import type { Interpretation } from "@/modules/ai/prompts/output.schema";
import type { PromptCard } from "@/modules/ai/types";
import { DEFAULT_TIMEOUT_MS, type CasePrompt, type EvalCase, type Variant } from "./cases";
import { interpretationWordCount } from "./words";

export type Usage = { input: number; output: number; cached: number };
export type OutputStatus = "ok" | "invalid_output" | "provider_error" | "error";

/** Một dòng `outputs.jsonl`. */
export type OutputRecord = {
  run_id: string;
  variant_id: string;
  case_id: string;
  model: string;
  prompt_version: string;
  reasoning_effort: string | null;
  /** Luôn false cho tới khi OpenAIProvider truyền `reasoning` (chưa hỗ trợ). */
  reasoning_effort_applied: boolean;
  max_output_tokens: number;
  timeout_ms: number;
  estimated_input_tokens: number;
  context_in_prompt: boolean | null;
  status: OutputStatus;
  /** Mã ProviderError, `INVALID_OUTPUT`, hoặc `UNEXPECTED`. */
  error_code: string | null;
  invalid_reason: string | null;
  latency_ms: number | null;
  usage: Usage | null;
  output: Interpretation | null;
  /** Text model trả về khi validator từ chối, để soi nguyên nhân. */
  raw_text: string | null;
  /** Tổng số từ AI viết của output hợp lệ (words.ts); null khi không có output. Run trước rubric-v2 không có field này. */
  word_count: number | null;
};

/** `run.json`: cấu hình đã chạy, đủ để so sánh hai lần chạy khác commit/prompt. */
export type RunMeta = {
  run_id: string;
  created_at: string;
  finished_at: string | null;
  git_commit: string | null;
  prompt_version: string;
  prompt_hash: string;
  max_input_tokens: number;
  cases_file: string;
  cases_version: number;
  cases_hash: string;
  case_ids: string[];
  variants: Variant[];
  concurrency: number;
  context_cases: number;
  context_in_prompt: number;
  retry: "none";
  /** Rubric người chấm dùng cho lần chạy này; run trước rubric-v2 không ghi (chấm theo rubric-v1). */
  rubric_version?: string;
  rubric_path?: string;
};

export type JudgeCard = {
  name_en: string;
  name_vi: string;
  position: string;
  position_label: string;
  orientation: PromptCard["orientation"];
  keywords: string[];
  meaning: string;
  topic_meaning: string | null;
  imagery: string | null;
};

export type JudgeCase = {
  id: string;
  topic: EvalCase["topic"];
  topic_label: string;
  spread_type: EvalCase["spread_type"];
  question: string;
  context: string | null;
  cards: JudgeCard[];
};

/** Một dòng `judge-input.jsonl` — không có biến thể, model, run id hay token (chấm mù). */
export type JudgeInputRecord = { blind_id: string; case: JudgeCase; word_count: number; output: Interpretation };

export type BlindMap = { run_id: string; candidates: Record<string, { variant_id: string; case_id: string }> };

export type RunCandidateArgs = { runId: string; variant: Variant; prompt: CasePrompt; provider: AIProvider };

export async function runCandidate({ runId, variant, prompt, provider }: RunCandidateArgs): Promise<OutputRecord> {
  const timeoutMs = variant.timeout_ms ?? DEFAULT_TIMEOUT_MS;
  const base: OutputRecord = {
    run_id: runId,
    variant_id: variant.id,
    case_id: prompt.caseId,
    model: variant.model,
    prompt_version: prompt.promptVersion,
    reasoning_effort: variant.reasoning_effort ?? null,
    reasoning_effort_applied: false,
    max_output_tokens: variant.max_output_tokens,
    timeout_ms: timeoutMs,
    estimated_input_tokens: prompt.estimatedInputTokens,
    context_in_prompt: prompt.contextInPrompt,
    status: "ok",
    error_code: null,
    invalid_reason: null,
    latency_ms: null,
    usage: null,
    output: null,
    raw_text: null,
    word_count: null,
  };

  let result: ProviderResult;
  try {
    result = await provider.interpret({ ...prompt.request, maxOutputTokens: variant.max_output_tokens, timeoutMs });
  } catch (error) {
    if (isProviderError(error)) {
      return { ...base, status: "provider_error", error_code: error.code, latency_ms: error.latencyMs ?? null };
    }
    // Lỗi ngoài ProviderError là bug cục bộ: ghi lại để báo cáo thấy, không làm hỏng cả lần chạy.
    return { ...base, status: "error", error_code: "UNEXPECTED" };
  }

  const answered = { ...base, model: result.model, latency_ms: result.latencyMs, usage: result.usage };
  let output: Interpretation;
  try {
    output = validateInterpretation(result.text, prompt.cards);
  } catch (error) {
    if (!(error instanceof InvalidOutputError)) throw error;
    return { ...answered, status: "invalid_output", error_code: "INVALID_OUTPUT", invalid_reason: error.reason, raw_text: result.text };
  }
  return { ...answered, output, word_count: interpretationWordCount(output) };
}

export type RunAllArgs = {
  runId: string;
  variants: Variant[];
  prompts: CasePrompt[];
  /** Gọi đúng một lần cho mỗi biến thể. */
  providerFor: (variant: Variant) => AIProvider;
  concurrency: number;
  /** Gọi khi từng kết quả xong (thứ tự hoàn thành) — dùng để ghi JSONL dần, chạy dở vẫn còn dữ liệu. */
  onRecord?: (record: OutputRecord) => void | Promise<void>;
};

/** Chạy mọi biến thể × case với tối đa `concurrency` lời gọi song song; trả kết quả theo thứ tự biến thể → case. */
export async function runAll({ runId, variants, prompts, providerFor, concurrency, onRecord }: RunAllArgs): Promise<OutputRecord[]> {
  const jobs = variants.flatMap((variant) => {
    const provider = providerFor(variant);
    return prompts.map((prompt) => ({ variant, prompt, provider }));
  });
  const results: OutputRecord[] = new Array(jobs.length);
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const index = next++;
      const record = await runCandidate({ runId, ...jobs[index] });
      results[index] = record;
      await onRecord?.(record);
    }
  };
  const width = Math.max(1, Math.min(concurrency, jobs.length));
  await Promise.all(Array.from({ length: width }, worker));
  return results;
}

/** Mã ẩn `cand-xxxxxxxx` từ CSPRNG (cũng dùng cho `pool`). */
export const defaultRandomId = () => `cand-${randomBytes(4).toString("hex")}`;

function judgeCard(card: PromptCard): JudgeCard {
  return {
    name_en: card.nameEn,
    name_vi: card.nameVi,
    position: card.position,
    position_label: card.positionLabel,
    orientation: card.orientation,
    keywords: card.keywords,
    meaning: card.meaning,
    topic_meaning: card.topicMeaning ?? null,
    imagery: card.imagery ?? null,
  };
}

export type BuildBlindSetArgs = {
  runId: string;
  cases: EvalCase[];
  prompts: CasePrompt[];
  records: OutputRecord[];
  randomId?: () => string;
  /** Số nguyên trong [0, max) — xáo thứ tự ứng viên trong một case. */
  randomInt?: (max: number) => number;
};

export function buildBlindSet({
  runId,
  cases,
  prompts,
  records,
  randomId = defaultRandomId,
  randomInt = (max) => cryptoRandomInt(max),
}: BuildBlindSetArgs): { judgeInput: JudgeInputRecord[]; blindMap: BlindMap } {
  const promptByCase = new Map(prompts.map((p) => [p.caseId, p]));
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

  const judgeInput: JudgeInputRecord[] = [];
  const candidates: BlindMap["candidates"] = {};
  for (const c of cases) {
    const prompt = promptByCase.get(c.id);
    if (!prompt) continue;
    const judgeCase: JudgeCase = {
      id: c.id,
      topic: c.topic,
      topic_label: TOPIC_LABELS[c.topic],
      spread_type: c.spread_type,
      question: c.question,
      context: c.context ?? null,
      cards: prompt.cards.map(judgeCard),
    };
    const ok = records.filter((r) => r.case_id === c.id && r.status === "ok" && r.output !== null);
    for (let i = ok.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [ok[i], ok[j]] = [ok[j], ok[i]];
    }
    for (const record of ok) {
      const blindId = freshId();
      candidates[blindId] = { variant_id: record.variant_id, case_id: record.case_id };
      const output = record.output as Interpretation;
      judgeInput.push({ blind_id: blindId, case: judgeCase, word_count: interpretationWordCount(output), output });
    }
  }
  return { judgeInput, blindMap: { run_id: runId, candidates } };
}
