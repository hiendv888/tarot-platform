// Implements: FR-READ-014, FR-READ-013, FR-READ-017, FR-READ-020
// Dựng context follow-up (hàm thuần, không DB — golden test chạy đúng hàm này). Chỉ gồm: câu hỏi gốc, bối cảnh gốc, lá
// (tên/vị trí/chiều, không ý nghĩa dài), summary + overall_interpretation gốc, ≤ 5 message mới nhất THUỘC
// reading hiện tại, câu hỏi mới (FR-READ-014). Message của reading khác bị lọc ở đây lần nữa dù truy vấn
// đã lọc theo reading — context không bao giờ trộn hội thoại giữa các reading (R5).
import { z } from "zod";
import { AppError } from "@/lib/http/errors";
import { buildFollowUpContext, type PromptContext } from "./context-builder";
import { toFollowUpCards, type DrawnCardRow } from "./grounding";
import type { PromptMessage } from "./types";

export type FollowUpPromptSource = {
  readingId: string;
  originalQuestion: string;
  /** `readings.context` (FR-READ-020); null khi reading không có bối cảnh. */
  originalContext?: string | null;
  cards: readonly DrawnCardRow[];
  /** `readings.interpretation` đã lưu (JSONB, v2 hoặc v3 — chỉ đọc summary + overall_interpretation). */
  interpretation: unknown;
  messages: readonly (PromptMessage & { readingId: string | null })[];
  question: string;
  maxInputTokens: number;
};

const storedInterpretationSchema = z.object({
  summary: z.string().trim().min(1),
  overall_interpretation: z.string().trim().min(1),
});

export function followUpPromptContext(src: FollowUpPromptSource): PromptContext {
  // Interpretation hỏng/thiếu ⇒ coi như reading chưa có luận giải; không hỏi tiếp trên nền dữ liệu sai (R7).
  const stored = storedInterpretationSchema.safeParse(src.interpretation);
  if (!stored.success) throw new AppError("READING_NOT_COMPLETED");
  const readingHistory: PromptMessage[] = src.messages
    .filter((m) => m.readingId === src.readingId)
    .map(({ role, content, createdAt }) => ({ role, content, createdAt }));
  return buildFollowUpContext({
    originalQuestion: src.originalQuestion,
    originalContext: src.originalContext ?? null,
    cards: toFollowUpCards(src.cards),
    summary: stored.data.summary,
    overallInterpretation: stored.data.overall_interpretation,
    readingHistory,
    question: src.question,
    maxInputTokens: src.maxInputTokens,
  });
}
