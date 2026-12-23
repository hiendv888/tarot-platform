// Implements: FR-DRAW-004, FR-DRAW-009, FR-DECK-009, FR-DECK-014
// Snapshot deck content của một lá tại thời điểm rút, lưu trong `reading_cards.snapshot`. Lịch sử và
// grounding luận giải đọc từ đây nên không đổi khi dataset cập nhật (DESIGN §2). Chỉ chứa nội dung
// của chiều đã rút: nguyên văn Waite (fallback + trích dẫn), bản dịch tiếng Việt có thể null, cặp nghĩa core
// hiện đại + imagery (FR-DECK-014) và đoạn theo chủ đề của reading (FR-DECK-009) khi có. Snapshot lưu trước
// khi có các trường lớp LLM soạn vẫn hợp lệ.
import { z } from "zod";
import { coreFor, topicMeaningFor, type TarotCard } from "@/modules/tarot/catalog";
import type { Topic } from "./schemas";
import type { DrawnCard, Orientation } from "./draw-engine";
import { positionLabel, type SpreadType } from "./spread-config";

export type CardSnapshot = {
  slug: string;
  nameEn: string;
  nameVi: string;
  image: string;
  thumb: string;
  position: string;
  positionLabel: string;
  orientation: Orientation;
  keywords: string[];
  meaning: string;
  keywordsVi: string[] | null;
  meaningVi: string | null;
  contentVersion: string;
  coreKeywords?: string[] | null;
  coreMeaning?: string | null;
  imagery?: string | null;
  coreContentVersion?: string | null;
  topicMeaning?: string | null;
  topicContentVersion?: string | null;
};

const nonEmpty = z.string().min(1);

const snapshotSchema = z.object({
  slug: nonEmpty,
  nameEn: nonEmpty,
  nameVi: nonEmpty,
  image: nonEmpty,
  thumb: nonEmpty,
  position: nonEmpty,
  positionLabel: nonEmpty,
  orientation: z.enum(["upright", "reversed"]),
  keywords: z.array(z.string()),
  meaning: nonEmpty,
  keywordsVi: z.array(z.string()).nullable(),
  meaningVi: z.string().nullable(),
  contentVersion: nonEmpty,
  coreKeywords: z.array(z.string()).nullable().optional(),
  coreMeaning: z.string().nullable().optional(),
  imagery: z.string().nullable().optional(),
  coreContentVersion: z.string().nullable().optional(),
  topicMeaning: z.string().nullable().optional(),
  topicContentVersion: z.string().nullable().optional(),
}) satisfies z.ZodType<CardSnapshot>;

export function buildSnapshot(card: TarotCard, drawn: DrawnCard, spread: SpreadType, topic: Topic): CardSnapshot {
  const o = drawn.orientation;
  const core = coreFor(card, o);
  const imagery = card.core?.imagery ?? null;
  const topicMeaning = topicMeaningFor(card, topic, o);
  return {
    slug: card.slug,
    nameEn: card.nameEn,
    nameVi: card.nameVi,
    image: card.image,
    thumb: card.thumb,
    position: drawn.position,
    positionLabel: positionLabel(spread, drawn.position),
    orientation: o,
    keywords: [...card.keywords[o]],
    meaning: card.meaning[o],
    keywordsVi: card.keywordsVi ? [...card.keywordsVi[o]] : null,
    meaningVi: card.meaningVi ? card.meaningVi[o] : null,
    contentVersion: card.contentVersion,
    coreKeywords: core ? [...core.keywords] : null,
    coreMeaning: core?.meaning ?? null,
    imagery,
    coreContentVersion: core || imagery ? card.coreContentVersion : null,
    topicMeaning,
    topicContentVersion: topicMeaning === null ? null : card.topicContentVersion,
  };
}

/** Đọc lại snapshot từ JSONB; sai shape → `null` để caller fail closed thay vì hiển thị nội dung thiếu (R7). */
export function parseSnapshot(json: unknown): CardSnapshot | null {
  const parsed = snapshotSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}
