// Implements: FR-CONT-004, FR-DECK-011 — title/description/Open Graph riêng cho từng /cards/{slug}.
import type { Metadata } from "next";
import { cardDetail } from "@/lib/i18n/cards";
import { pageMetadata } from "@/lib/seo";
import type { TarotCard } from "@/modules/tarot/catalog";

const DESCRIPTION_MAX = 160;
const DESCRIPTION_KEYWORDS = 4;

/** `<nameVi> (<nameEn>) — Ý nghĩa lá bài tarot` (FR-CONT-004). */
export function cardPageTitle(card: Pick<TarotCard, "nameVi" | "nameEn">): string {
  return `${card.nameVi} (${card.nameEn}) — ${cardDetail.titleSuffix}`;
}

/** Mô tả ≤ 160 ký tự: tên lá + vài từ khoá xuôi (ưu tiên tiếng Việt), bớt từ khoá nếu quá dài. */
export function cardPageDescription(card: Pick<TarotCard, "nameVi" | "nameEn" | "keywords" | "keywordsVi">): string {
  const keywords = (card.keywordsVi ?? card.keywords).upright;
  for (let n = Math.min(DESCRIPTION_KEYWORDS, keywords.length); n >= 0; n -= 1) {
    const text = cardDetail.metaDescription(card.nameVi, card.nameEn, keywords.slice(0, n));
    if (text.length <= DESCRIPTION_MAX || n === 0) return text;
  }
  return cardDetail.metaDescription(card.nameVi, card.nameEn, []);
}

export function cardMetadata(card: TarotCard): Metadata {
  return pageMetadata({
    title: cardPageTitle(card),
    description: cardPageDescription(card),
    path: `/cards/${card.slug}`,
    image: { url: card.image, alt: cardDetail.imageAlt(card.nameVi, card.nameEn) },
  });
}
