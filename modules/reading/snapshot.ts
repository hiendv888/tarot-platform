// Implements: FR-DRAW-004, FR-DRAW-009
// Snapshot deck content của một lá tại thời điểm rút, lưu trong `reading_cards.snapshot`. Lịch sử và
// grounding luận giải đọc từ đây nên không đổi khi dataset cập nhật (DESIGN §2). Chỉ chứa nội dung
// của chiều đã rút; tiếng Anh (Waite) là grounding, tiếng Việt là lớp hiển thị có thể null.
import { z } from "zod";
import type { TarotCard } from "@/modules/tarot/catalog";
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
}) satisfies z.ZodType<CardSnapshot>;

export function buildSnapshot(card: TarotCard, drawn: DrawnCard, spread: SpreadType): CardSnapshot {
  const o = drawn.orientation;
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
  };
}

/** Đọc lại snapshot từ JSONB; sai shape → `null` để caller fail closed thay vì hiển thị nội dung thiếu (R7). */
export function parseSnapshot(json: unknown): CardSnapshot | null {
  const parsed = snapshotSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}
