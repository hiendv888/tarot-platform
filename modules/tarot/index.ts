// Implements: FR-DECK-008, FR-DECK-012, FR-DECK-009, FR-DECK-014
// Catalog từ dataset đóng gói trong bundle server (không đọc DB khi rút bài — PLAN §4.4).
import deck from "@/data/tarot/deck.json";
import core from "@/data/tarot/interpretations/core.json";
import topics from "@/data/tarot/interpretations/topics.json";
import vi from "@/data/tarot/i18n/vi.json";
import { createCatalog, requireComplete, type Catalog, type TarotCard } from "./catalog";

export * from "./catalog";

let cached: Catalog | undefined;

export function getCatalog(): Catalog {
  cached ??= createCatalog(deck as unknown, vi as unknown, { core: core as unknown, topics: topics as unknown });
  return cached;
}

/** Catalog đủ 78 lá hợp lệ hoặc ném DeckUnavailableError (fail closed — FR-DECK-008). */
export function getCompleteCatalog(): Catalog {
  return requireComplete(getCatalog());
}

export function findCard(slug: string): TarotCard | undefined {
  return getCatalog().bySlug.get(slug);
}

export type CardSummary = {
  id: string;
  slug: string;
  name_en: string;
  name_vi: string;
  arcana: TarotCard["arcana"];
  suit: TarotCard["suit"];
  number: number;
  thumb: string;
};

export function toCardSummary(c: TarotCard): CardSummary {
  return { id: c.id, slug: c.slug, name_en: c.nameEn, name_vi: c.nameVi, arcana: c.arcana, suit: c.suit, number: c.number, thumb: c.thumb };
}

export function toCardDetail(c: TarotCard) {
  return {
    ...toCardSummary(c),
    image: c.image,
    keywords: c.keywords,
    meaning: c.meaning,
    keywords_vi: c.keywordsVi,
    meaning_vi: c.meaningVi,
    description: c.description,
    image_source: c.imageSource,
    image_license: c.imageLicense,
    source_reference: c.sourceReference,
    content_version: c.contentVersion,
    review_status: c.reviewStatus,
  };
}
