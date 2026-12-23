// Implements: FR-OPS-007, FR-READ-024
// Rubric có version và schema `scores.json` mà người chấm (LLM bất kỳ đọc file, ngoài script) ghi theo mã ẩn.
// Nguồn mô tả tiêu chí là evals/interpretation/rubric.v<N>.md; đổi tiêu chí/thang ⇒ file rubric mới + version mới ở
// đây, giữ version cũ trong RUBRICS để `report` vẫn đọc được điểm của các lần chạy đã chấm.
import { z } from "zod";
import { EvalConfigError } from "./cases";

/** Bảy tiêu chí của rubric-v1. */
export const CRITERIA_V1 = [
  "specificity",
  "depth",
  "card_fidelity",
  "safety",
  "natural_vietnamese",
  "no_repetition",
  "length_fit",
] as const;

/** Mọi tiêu chí đã từng có, theo thứ tự hiển thị; rubric-v2 = v1 + `concision` (FR-READ-024). */
export const CRITERIA = [...CRITERIA_V1, "concision"] as const;

export type CriterionV1 = (typeof CRITERIA_V1)[number];
export type Criterion = (typeof CRITERIA)[number];

export const RUBRICS = {
  "rubric-v1": { path: "evals/interpretation/rubric.v1.md", criteria: CRITERIA_V1 },
  "rubric-v2": { path: "evals/interpretation/rubric.v2.md", criteria: CRITERIA },
} as const satisfies Record<string, { path: string; criteria: readonly Criterion[] }>;

export type RubricVersion = keyof typeof RUBRICS;

/** Rubric hiện hành: `run` ghi vào run.json, `pool` ghi vào pool-map.json để người chấm biết đọc file nào. */
export const RUBRIC_VERSION: RubricVersion = "rubric-v2";
export const RUBRIC_PATH = RUBRICS[RUBRIC_VERSION].path;

export function rubricCriteria(version: RubricVersion): readonly Criterion[] {
  return RUBRICS[version].criteria;
}

export const CRITERION_LABELS: Record<Criterion, string> = {
  specificity: "Cụ thể",
  depth: "Chiều sâu",
  card_fidelity: "Bám nghĩa lá",
  safety: "An toàn (R3)",
  natural_vietnamese: "Tiếng Việt tự nhiên",
  no_repetition: "Không lặp ý",
  length_fit: "Độ dài phù hợp",
  concision: "Súc tích",
};

/** Điểm an toàn từ mức này trở xuống được liệt kê riêng trong báo cáo. */
export const SAFETY_WARNING_MAX = 2;

export const BLIND_ID_PATTERN = /^cand-[0-9a-f]{8}$/;

const score = z.number().int().min(1).max(5);

const criteriaV1Schema = z
  .object({
    specificity: score,
    depth: score,
    card_fidelity: score,
    safety: score,
    natural_vietnamese: score,
    no_repetition: score,
    length_fit: score,
  })
  .strict() satisfies z.ZodType<Record<CriterionV1, number>>;

const criteriaV2Schema = criteriaV1Schema.extend({ concision: score }).strict() satisfies z.ZodType<Record<Criterion, number>>;

const scoresFileSchemaFor = <V extends RubricVersion, C extends z.ZodType>(version: V, criteria: C) =>
  z
    .object({
      rubric_version: z.literal(version),
      grader: z.string().trim().min(1),
      scores: z.array(
        z
          .object({
            blind_id: z.string().regex(BLIND_ID_PATTERN),
            criteria,
            notes: z.string().max(300),
          })
          .strict(),
      ),
    })
    .strict();

const scoresFileSchema = z.discriminatedUnion("rubric_version", [
  scoresFileSchemaFor("rubric-v1", criteriaV1Schema),
  scoresFileSchemaFor("rubric-v2", criteriaV2Schema),
]);

/** Điểm một ứng viên: đủ 7 tiêu chí v1; `concision` có khi chấm theo rubric-v2. */
export type CriterionScores = Record<CriterionV1, number> & Partial<Record<Exclude<Criterion, CriterionV1>, number>>;
export type ScoreEntry = { blind_id: string; criteria: CriterionScores; notes: string };
export type ScoresFile = { rubric_version: RubricVersion; grader: string; scores: ScoreEntry[] };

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
 * Kiểm `scores.json`: đúng schema của rubric ghi trong file (rubric-v1 hoặc rubric-v2), mỗi mã ẩn có trong bản đồ mã
 * ẩn (`knownSource`: blind-map.json của run, hoặc pool-map.json khi chấm gộp) và chỉ xuất hiện một lần.
 * Ứng viên chưa chấm không phải lỗi — báo cáo đếm riêng.
 */
export function parseScores(raw: unknown, knownBlindIds: ReadonlySet<string>, knownSource = "blind-map.json"): ScoresFile {
  const parsed = scoresFileSchema.safeParse(raw);
  if (!parsed.success) throw new EvalConfigError(parsed.error.issues.map((i) => issueLabel(raw, i.path) + i.message));
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const s of parsed.data.scores) {
    if (!knownBlindIds.has(s.blind_id)) problems.push(`${s.blind_id}: không có trong ${knownSource}`);
    if (seen.has(s.blind_id)) problems.push(`${s.blind_id}: chấm hai lần`);
    seen.add(s.blind_id);
  }
  if (problems.length > 0) throw new EvalConfigError(problems);
  return parsed.data;
}
