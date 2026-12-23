// Implements: FR-READ-005, FR-READ-008, FR-READ-010, FR-READ-017, FR-READ-021
// Hậu kiểm output LLM trước khi lưu: JSON + Zod strict, chuỗi bắt buộc không rỗng, cards_analysis khớp
// đúng tập lá đã rút (name_en, position, orientation), free text không nhắc tên lá nào ngoài tập đã rút — tên
// tiếng Anh, và tên tiếng Việt dạng Title Case của catalog (R2) — không chứa canary của system prompt.
// Lỗi là InvalidOutputError (retryable — FR-READ-010); message không mang nội dung output (R5).
import { AppError } from "@/lib/http/errors";
import {
  FollowUpSchema,
  InterpretationSchema,
  type FollowUpAnswer,
  type Interpretation,
} from "@/modules/ai/prompts/output.schema";
import { TAROT_CANARY } from "@/modules/ai/prompts/system.prompt";
import type { PromptCard } from "@/modules/ai/types";
import { getCatalog } from "@/modules/tarot";
import type { z } from "zod";
import { createForeignCardDetector } from "./history-redaction";

export type InvalidOutputReason = "not_json" | "schema" | "empty_field" | "cards_mismatch" | "foreign_card" | "canary";

export class InvalidOutputError extends AppError {
  /** Output sai được thử lại như lỗi tạm thời (withRetry đọc cờ này). */
  readonly retryable = true;
  readonly reason: InvalidOutputReason;

  constructor(reason: InvalidOutputReason) {
    super("INVALID_OUTPUT");
    this.name = "InvalidOutputError";
    this.reason = reason;
  }
}

/** `nameVi` (snapshot) tuỳ chọn: thiếu thì bộ phát hiện lá lạ lấy tên tiếng Việt của lá từ catalog. */
export type DrawnCard = Pick<PromptCard, "nameEn" | "position" | "orientation"> & Partial<Pick<PromptCard, "nameVi">>;

const CANARY = TAROT_CANARY.toLowerCase();

function assertNoCanary(text: string): void {
  if (text.toLowerCase().includes(CANARY)) throw new InvalidOutputError("canary");
}

function parseJson(text: string): unknown {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new InvalidOutputError("not_json");
  }
  // Bắt cả canary bị escape unicode trong chuỗi JSON (tarot-…).
  assertNoCanary(JSON.stringify(data));
  return data;
}

function parseWith<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const emptyString = result.error.issues.some(
    (issue) => issue.code === "too_small" && "origin" in issue && issue.origin === "string",
  );
  throw new InvalidOutputError(emptyString ? "empty_field" : "schema");
}

const normName = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
const cardKey = (name: string, position: string, orientation: string) =>
  `${normName(name)}|${position.trim()}|${orientation}`;

function assertCardsMatch(analysis: Interpretation["cards_analysis"], drawn: DrawnCard[]): void {
  const expected = drawn.map((c) => cardKey(c.nameEn, c.position, c.orientation)).sort();
  const actual = analysis.map((a) => cardKey(a.card_name, a.position, a.orientation)).sort();
  const same = expected.length === actual.length && expected.every((key, i) => key === actual[i]);
  if (!same) throw new InvalidOutputError("cards_mismatch");
}

/** Mọi trường văn bản tự do của output (card_name đã được assertCardsMatch kiểm riêng). */
function freeTextOf(out: Interpretation): string[] {
  return [
    out.summary,
    out.overall_interpretation,
    out.advice,
    ...out.positive_aspects,
    ...out.challenges,
    ...out.reflection_questions,
    ...out.cards_analysis.map((a) => a.interpretation),
  ];
}

/** Free text nhắc lá không có trong reading = bịa lá, dù cards_analysis khớp (R2, FR-READ-008). */
function assertNoForeignCard(out: Interpretation, drawn: DrawnCard[]): void {
  const mentionsForeign = createForeignCardDetector(getCatalog().cards, drawn);
  if (freeTextOf(out).some(mentionsForeign)) throw new InvalidOutputError("foreign_card");
}

export function validateInterpretation(text: string, drawn: DrawnCard[]): Interpretation {
  assertNoCanary(text);
  const parsed = parseWith(InterpretationSchema, parseJson(text));
  assertCardsMatch(parsed.cards_analysis, drawn);
  assertNoForeignCard(parsed, drawn);
  return parsed;
}

export function validateFollowUp(text: string): FollowUpAnswer {
  assertNoCanary(text);
  return parseWith(FollowUpSchema, parseJson(text));
}
