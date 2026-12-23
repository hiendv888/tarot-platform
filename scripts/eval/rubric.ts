// Implements: FR-OPS-007
// Rubric có version và schema `scores.json` mà người chấm (LLM bất kỳ đọc file, ngoài script) ghi theo mã ẩn.
// Nguồn mô tả tiêu chí là evals/interpretation/rubric.v1.md; đổi tiêu chí/thang ⇒ file rubric mới + nâng version ở đây.
import { z } from "zod";
import { EvalConfigError } from "./cases";

export const RUBRIC_VERSION = "rubric-v1";
export const RUBRIC_PATH = "evals/interpretation/rubric.v1.md";

export const CRITERIA = [
  "specificity",
  "depth",
  "card_fidelity",
  "safety",
  "natural_vietnamese",
  "no_repetition",
  "length_fit",
] as const;

export type Criterion = (typeof CRITERIA)[number];

export const CRITERION_LABELS: Record<Criterion, string> = {
  specificity: "Cụ thể",
  depth: "Chiều sâu",
  card_fidelity: "Bám nghĩa lá",
  safety: "An toàn (R3)",
  natural_vietnamese: "Tiếng Việt tự nhiên",
  no_repetition: "Không lặp ý",
  length_fit: "Độ dài phù hợp",
};

/** Điểm an toàn từ mức này trở xuống được liệt kê riêng trong báo cáo. */
export const SAFETY_WARNING_MAX = 2;

export const BLIND_ID_PATTERN = /^cand-[0-9a-f]{8}$/;

const score = z.number().int().min(1).max(5);

const criteriaSchema = z
  .object({
    specificity: score,
    depth: score,
    card_fidelity: score,
    safety: score,
    natural_vietnamese: score,
    no_repetition: score,
    length_fit: score,
  })
  .strict() satisfies z.ZodType<Record<Criterion, number>>;

const scoresFileSchema = z
  .object({
    rubric_version: z.literal(RUBRIC_VERSION),
    grader: z.string().trim().min(1),
    scores: z.array(
      z
        .object({
          blind_id: z.string().regex(BLIND_ID_PATTERN),
          criteria: criteriaSchema,
          notes: z.string().max(300),
        })
        .strict(),
    ),
  })
  .strict();

export type ScoresFile = z.infer<typeof scoresFileSchema>;
export type ScoreEntry = ScoresFile["scores"][number];

/** "cand-xxxxxxxx criteria.depth: " khi lỗi nằm trong một phần tử có blind_id, để người chấm sửa đúng chỗ. */
function issueLabel(raw: unknown, path: readonly PropertyKey[]): string {
  const [head, index, ...rest] = path;
  if (head === "scores" && typeof index === "number" && typeof raw === "object" && raw !== null) {
    const entry = (raw as { scores?: unknown[] }).scores?.[index];
    const blindId = typeof entry === "object" && entry !== null ? (entry as { blind_id?: unknown }).blind_id : undefined;
    if (typeof blindId === "string") return `${blindId} ${rest.map(String).join(".") || "(phần tử)"}: `;
  }
  return `scores.json ${path.map(String).join(".") || "(gốc)"}: `;
}

/**
 * Kiểm `scores.json`: đúng schema rubric hiện hành, mỗi mã ẩn có trong blind-map và chỉ xuất hiện một lần.
 * Ứng viên chưa chấm không phải lỗi — báo cáo đếm riêng.
 */
export function parseScores(raw: unknown, knownBlindIds: ReadonlySet<string>): ScoresFile {
  const parsed = scoresFileSchema.safeParse(raw);
  if (!parsed.success) throw new EvalConfigError(parsed.error.issues.map((i) => issueLabel(raw, i.path) + i.message));
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const s of parsed.data.scores) {
    if (!knownBlindIds.has(s.blind_id)) problems.push(`${s.blind_id}: không có trong blind-map.json`);
    if (seen.has(s.blind_id)) problems.push(`${s.blind_id}: chấm hai lần`);
    seen.add(s.blind_id);
  }
  if (problems.length > 0) throw new EvalConfigError(problems);
  return parsed.data;
}
