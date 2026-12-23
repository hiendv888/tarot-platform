// Implements: FR-DRAW-004, FR-HIST-001, FR-HIST-003, FR-HIST-005, FR-DECK-014, FR-READ-020, FR-ANA-003
// Hình dạng reading trả ra API (snake_case), dùng chung cho POST /readings, /readings/daily,
// GET /readings/{id} và trang kết quả. Vị trí/chiều/thứ tự lấy từ cột `reading_cards` (nguồn sự thật);
// tên, ảnh, ý nghĩa lấy từ snapshot lúc rút — không tra lại dataset hiện tại.
import type { ConversationMessage, Reading, ReadingCard, ReadingFeedback } from "@/generated/prisma/client";
import { parseSnapshot } from "./snapshot";

export type ReadingStatusDto = "pending" | "interpreting" | "completed" | "failed" | "blocked_safety";

export type ReadingCardRecord = Pick<ReadingCard, "cardId" | "position" | "orientation" | "displayOrder" | "snapshot">;
export type ReadingRecord = Pick<
  Reading,
  "id" | "status" | "topic" | "spreadType" | "question" | "context" | "isDaily" | "createdAt" | "interpretation" | "failureCount"
> & {
  cards: ReadingCardRecord[];
  /** Đánh giá hiện tại của owner (FR-ANA-003); vắng mặt với reading vừa tạo — DTO trả `null`. */
  feedback?: Pick<ReadingFeedback, "rating"> | null;
};

// --- Đánh giá luận giải (FR-ANA-003): API dùng "up"/"down", DB lưu 1/-1 (CHECK rating IN (-1, 1)). ---

export const FEEDBACK_RATINGS = ["up", "down"] as const;
export type FeedbackRatingDto = (typeof FEEDBACK_RATINGS)[number];
export const FEEDBACK_RATING_VALUE = { up: 1, down: -1 } as const satisfies Record<FeedbackRatingDto, 1 | -1>;

/** Giá trị lưu trong `reading_feedback.rating` → "up"/"down"; giá trị khác (không thể có do CHECK) ⇒ null. */
export function toFeedbackDto(rating: number | null | undefined): FeedbackRatingDto | null {
  if (rating === FEEDBACK_RATING_VALUE.up) return "up";
  if (rating === FEEDBACK_RATING_VALUE.down) return "down";
  return null;
}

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
  /** Bối cảnh tuỳ chọn (FR-READ-020) — chỉ ở chi tiết cho owner, không có trong danh sách lịch sử. */
  context: string | null;
  is_daily: boolean;
  created_at: string;
  cards: ReadingCardDto[];
  interpretation: unknown;
  failure_count: number;
  /** Đánh giá 👍/👎 hiện tại của owner, `null` khi chưa đánh giá (FR-ANA-003). Không có trong danh sách lịch sử. */
  feedback: FeedbackRatingDto | null;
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
    // Trang kết quả hiển thị nghĩa core (tiếng Việt, cùng nguồn với grounding) khi snapshot có — FR-DECK-014.
    keywords_vi: s.coreKeywords && s.coreMeaning ? s.coreKeywords : s.keywordsVi,
    meaning_vi: s.coreKeywords && s.coreMeaning ? s.coreMeaning : s.meaningVi,
  };
}

export function toReadingDto(reading: ReadingRecord): ReadingDto {
  return {
    id: reading.id,
    status: toStatusDto(reading.status),
    topic: reading.topic,
    spread_type: reading.spreadType,
    question: reading.question,
    context: reading.context ?? null,
    is_daily: reading.isDaily,
    created_at: reading.createdAt.toISOString(),
    cards: byDisplayOrder(reading.cards).map(toCardDto),
    interpretation: reading.interpretation ?? null,
    failure_count: reading.failureCount,
    feedback: toFeedbackDto(reading.feedback?.rating),
  };
}

// --- Danh sách lịch sử (FR-HIST-001): phần tử nhẹ, không ý nghĩa lá, không interpretation, không bối cảnh. ---

export const LIST_QUESTION_MAX = 120;

export type ReadingListRecord = Omit<ReadingRecord, "interpretation" | "failureCount" | "context" | "feedback">;

export type ReadingListCardDto = Pick<
  ReadingCardDto,
  "card_id" | "slug" | "name_en" | "name_vi" | "position" | "position_label" | "orientation" | "thumb" | "display_order"
>;

export type ReadingListItemDto = Omit<ReadingDto, "cards" | "interpretation" | "failure_count" | "context" | "feedback"> & {
  cards: ReadingListCardDto[];
};

/** Trích đoạn tối đa `max` ký tự (đếm theo code point, kể cả dấu "…" khi bị cắt). */
export function excerpt(text: string, max: number = LIST_QUESTION_MAX): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("")}…`;
}

export function toReadingListItemDto(reading: ReadingListRecord): ReadingListItemDto {
  return {
    id: reading.id,
    status: toStatusDto(reading.status),
    topic: reading.topic,
    spread_type: reading.spreadType,
    question: excerpt(reading.question),
    is_daily: reading.isDaily,
    created_at: reading.createdAt.toISOString(),
    cards: byDisplayOrder(reading.cards).map((row) => {
      const c = toCardDto(row);
      return {
        card_id: c.card_id,
        slug: c.slug,
        name_en: c.name_en,
        name_vi: c.name_vi,
        position: c.position,
        position_label: c.position_label,
        orientation: c.orientation,
        thumb: c.thumb,
        display_order: c.display_order,
      };
    }),
  };
}

// --- Hội thoại (FR-HIST-005). ---

export type MessageRecord = Pick<ConversationMessage, "id" | "role" | "content" | "createdAt">;
export type MessageDto = { id: string; role: string; content: string; created_at: string };

export function toMessageDto(m: MessageRecord): MessageDto {
  return { id: m.id, role: m.role, content: m.content, created_at: m.createdAt.toISOString() };
}

