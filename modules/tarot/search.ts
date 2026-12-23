// Implements: FR-DECK-010
import type { TarotCard } from "./catalog";

/** Chuẩn hoá để tìm kiếm: bỏ dấu tiếng Việt (kể cả đ), lowercase, gộp khoảng trắng. */
export function normalizeSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function matchesCardQuery(card: Pick<TarotCard, "nameEn" | "nameVi" | "slug">, query: string): boolean {
  const q = normalizeSearch(query);
  if (q === "") return true;
  return [card.nameVi, card.nameEn, card.slug.replace(/-/g, " ")].some((s) => normalizeSearch(s).includes(q));
}
