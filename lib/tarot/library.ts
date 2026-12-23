// Implements: FR-DECK-010 — nhóm 78 lá cho /cards (Ẩn Chính + 4 bộ) và lọc theo tên (bỏ dấu).
// Dùng được ở client: chỉ import hàm tìm kiếm thuần và type, không kéo catalog/dataset vào bundle.
import { cardGroupLabels } from "@/lib/i18n/cards";
import type { Suit, TarotCard } from "@/modules/tarot/catalog";
import { matchesCardQuery } from "@/modules/tarot/search";

export type LibraryGroupId = "major" | Suit;

export const LIBRARY_GROUP_ORDER: readonly LibraryGroupId[] = ["major", "wands", "cups", "swords", "pentacles"];

/** Dữ liệu tối thiểu một ô lá bài cần ở client — không có ý nghĩa, mô tả hay nguồn. */
export type LibraryCard = { slug: string; nameVi: string; nameEn: string; thumb: string };

export type LibraryGroup = { id: LibraryGroupId; title: string; titleEn: string; cards: LibraryCard[] };

export type LibrarySource = Pick<TarotCard, "slug" | "nameVi" | "nameEn" | "thumb" | "arcana" | "suit" | "number">;

export function toLibraryCard(card: LibrarySource): LibraryCard {
  return { slug: card.slug, nameVi: card.nameVi, nameEn: card.nameEn, thumb: card.thumb };
}

export function groupIdOf(card: Pick<TarotCard, "arcana" | "suit">): LibraryGroupId {
  return card.arcana === "major" || card.suit === null ? "major" : card.suit;
}

/** 5 nhóm theo thứ tự cố định, lá trong nhóm theo `number` (Ẩn Chính 0–21, Ẩn Phụ Ace → King). */
export function buildLibraryGroups(cards: readonly LibrarySource[]): LibraryGroup[] {
  return LIBRARY_GROUP_ORDER.map((id) => ({
    id,
    ...cardGroupLabels[id],
    cards: cards
      .filter((card) => groupIdOf(card) === id)
      .sort((a, b) => a.number - b.number)
      .map(toLibraryCard),
  }));
}

/** Lọc theo tên VI/EN hoặc slug, không phân biệt dấu/hoa thường; bỏ nhóm không còn lá nào. */
export function filterLibraryGroups(groups: readonly LibraryGroup[], query: string): LibraryGroup[] {
  return groups
    .map((group) => ({ ...group, cards: group.cards.filter((card) => matchesCardQuery(card, query)) }))
    .filter((group) => group.cards.length > 0);
}
