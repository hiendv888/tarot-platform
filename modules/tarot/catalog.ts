// Implements: FR-DECK-008, FR-DECK-006
// Catalog 78 lá trong bộ nhớ, dựng từ dataset đã đóng gói. Dataset hỏng → catalog incomplete → fail closed (R7).
import { rawCardSchema, viLayerSchema, type RawCard } from "./schema";

export const DECK_SIZE = 78;

export type Orientation = "upright" | "reversed";
export type Suit = "wands" | "cups" | "swords" | "pentacles";

export type TarotCard = {
  id: string;
  slug: string;
  nameEn: string;
  nameVi: string;
  arcana: "major" | "minor";
  suit: Suit | null;
  number: number;
  keywords: Record<Orientation, string[]>;
  meaning: Record<Orientation, string>;
  keywordsVi: Record<Orientation, string[]> | null;
  meaningVi: Record<Orientation, string> | null;
  description: string;
  image: string;
  thumb: string;
  imageSource: string;
  imageLicense: string;
  sourceReference: RawCard["source_reference"];
  contentVersion: string;
  reviewStatus: "draft" | "approved" | "none";
  interpretations: Record<string, string>;
};

export type Catalog = {
  contentVersion: string;
  isComplete: boolean;
  problems: string[];
  cards: TarotCard[];
  bySlug: Map<string, TarotCard>;
  byId: Map<string, TarotCard>;
};

export class DeckUnavailableError extends Error {
  constructor(readonly problems: string[]) {
    super("deck unavailable");
    this.name = "DeckUnavailableError";
  }
}

export function createCatalog(rawCards: unknown, rawVi: unknown): Catalog {
  const problems: string[] = [];
  const cards: TarotCard[] = [];
  const vi = rawVi === undefined ? null : viLayerSchema.safeParse(rawVi);
  if (vi && !vi.success) problems.push("vi layer invalid");
  const viCards = vi?.success ? vi.data.cards : {};
  const reviewStatus = vi?.success ? vi.data.review_status : "none";

  if (!Array.isArray(rawCards)) {
    problems.push("dataset is not an array");
  } else {
    rawCards.forEach((raw, index) => {
      const parsed = rawCardSchema.safeParse(raw);
      if (!parsed.success) {
        problems.push(`card #${index} invalid: ${parsed.error.issues.map((i) => i.path.join(".")).join(", ")}`);
        return;
      }
      const c = parsed.data;
      const v = viCards[c.slug];
      cards.push({
        id: c.id,
        slug: c.slug,
        nameEn: c.name_en,
        nameVi: v?.name_vi ?? c.name_en,
        arcana: c.arcana,
        suit: c.suit,
        number: c.number,
        keywords: c.keywords,
        meaning: c.meaning,
        keywordsVi: v?.keywords_vi ?? null,
        meaningVi: v?.meaning_vi ?? null,
        description: c.description,
        image: c.image,
        thumb: c.thumb,
        imageSource: c.image_source,
        imageLicense: c.image_license,
        sourceReference: c.source_reference,
        contentVersion: c.content_version,
        reviewStatus: v ? reviewStatus : "none",
        interpretations: c.interpretations ?? {},
      });
    });
  }

  const bySlug = new Map(cards.map((c) => [c.slug, c]));
  const byId = new Map(cards.map((c) => [c.id, c]));
  if (bySlug.size !== cards.length) problems.push("duplicate slug");
  if (byId.size !== cards.length) problems.push("duplicate id");
  if (cards.length !== DECK_SIZE) problems.push(`expected ${DECK_SIZE} cards, got ${cards.length}`);
  const versions = new Set(cards.map((c) => c.contentVersion));
  if (versions.size > 1) problems.push("mixed content_version");

  return {
    contentVersion: cards[0]?.contentVersion ?? "unknown",
    isComplete: problems.filter((p) => p !== "vi layer invalid").length === 0,
    problems,
    cards,
    bySlug,
    byId,
  };
}

export function requireComplete(catalog: Catalog): Catalog {
  if (!catalog.isComplete) throw new DeckUnavailableError(catalog.problems);
  return catalog;
}
