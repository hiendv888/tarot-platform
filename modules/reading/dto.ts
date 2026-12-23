// Implements: FR-DRAW-004, FR-HIST-003
// Hình dạng reading trả ra API (snake_case), dùng chung cho POST /readings, /readings/daily,
// GET /readings/{id} và trang kết quả. Vị trí/chiều/thứ tự lấy từ cột `reading_cards` (nguồn sự thật);
// tên, ảnh, ý nghĩa lấy từ snapshot lúc rút — không tra lại dataset hiện tại.
import type { Reading, ReadingCard } from "@/generated/prisma/client";
import { parseSnapshot } from "./snapshot";

export type ReadingStatusDto = "pending" | "interpreting" | "completed" | "failed" | "blocked_safety";

export type ReadingCardRecord = Pick<ReadingCard, "cardId" | "position" | "orientation" | "displayOrder" | "snapshot">;
export type ReadingRecord = Pick<
  Reading,
  "id" | "status" | "topic" | "spreadType" | "question" | "isDaily" | "createdAt" | "interpretation" | "failureCount"
> & { cards: ReadingCardRecord[] };

export type ReadingCardDto = {
  card_id: string;
  slug: string;
  name_en: string;
  name_vi: string;
  position: string;
  position_label: string;
  orientation: string;
  image: string;
  thumb: string;
  display_order: number;
  keywords: string[];
  meaning: string;
  keywords_vi: string[] | null;
  meaning_vi: string | null;
};

export type ReadingDto = {
  id: string;
  status: ReadingStatusDto;
  topic: string;
  spread_type: string;
  question: string;
  is_daily: boolean;
  created_at: string;
  cards: ReadingCardDto[];
  interpretation: unknown;
  failure_count: number;
};

export class SnapshotMissingError extends Error {
  constructor() {
    super("reading card snapshot missing or invalid");
    this.name = "SnapshotMissingError";
  }
}

export function toStatusDto(status: ReadingRecord["status"]): ReadingStatusDto {
  return status.toLowerCase() as ReadingStatusDto;
}

function byDisplayOrder(cards: readonly ReadingCardRecord[]): ReadingCardRecord[] {
  return [...cards].sort((a, b) => a.displayOrder - b.displayOrder);
}

function toCardDto(row: ReadingCardRecord): ReadingCardDto {
  const s = parseSnapshot(row.snapshot);
  if (!s) throw new SnapshotMissingError();
  return {
    card_id: row.cardId,
    slug: s.slug,
    name_en: s.nameEn,
    name_vi: s.nameVi,
    position: row.position,
    position_label: s.positionLabel,
    orientation: row.orientation,
    image: s.image,
    thumb: s.thumb,
    display_order: row.displayOrder,
    keywords: s.keywords,
    meaning: s.meaning,
    keywords_vi: s.keywordsVi,
    meaning_vi: s.meaningVi,
  };
}

export function toReadingDto(reading: ReadingRecord): ReadingDto {
  return {
    id: reading.id,
    status: toStatusDto(reading.status),
    topic: reading.topic,
    spread_type: reading.spreadType,
    question: reading.question,
    is_daily: reading.isDaily,
    created_at: reading.createdAt.toISOString(),
    cards: byDisplayOrder(reading.cards).map(toCardDto),
    interpretation: reading.interpretation ?? null,
    failure_count: reading.failureCount,
  };
}
