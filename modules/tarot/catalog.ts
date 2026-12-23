// Implements: FR-DECK-008, FR-DECK-006, FR-DECK-009, FR-DECK-014
// Catalog 78 lá trong bộ nhớ, dựng từ dataset đã đóng gói. Dataset hỏng → catalog incomplete → fail closed (R7).
// Hai lớp LLM soạn (core: nghĩa chung hiện đại + mô tả hình; topics: ý nghĩa theo chủ đề) là tuỳ chọn: lớp sai,
// chưa duyệt hoặc lệch phiên bản deck bị bỏ qua cả lớp (ghi vào `problems`) mà không làm deck incomplete —
// grounding quay về nguyên văn Waite.
import { coreLayerSchema, rawCardSchema, TOPIC_KEYS, topicsLayerSchema, viLayerSchema, type RawCard } from "./schema";

export const DECK_SIZE = 78;

export type Orientation = "upright" | "reversed";
export type Suit = "wands" | "cups" | "swords" | "pentacles";
export type TopicKey = (typeof TOPIC_KEYS)[number];
/** Đoạn theo chủ đề × chiều; `null` = đoạn trượt duyệt/cổng tất định. */
export type TopicMeanings = Record<TopicKey, Record<Orientation, string | null>>;
/** Lớp nghĩa chung hiện đại; `null` theo từng field = trượt duyệt → dùng Waite cho field đó. */
export type CoreContent = {
  keywords: Record<Orientation, string[] | null>;
  meaning: Record<Orientation, string | null>;
  imagery: string | null;
};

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
  core: CoreContent | null;
  /** `content_version` của lớp core / lớp chủ đề đã nạp, ghi vào snapshot để truy vết. */
  coreContentVersion: string | null;
  topicMeanings: TopicMeanings | null;
  topicContentVersion: string | null;
};

export type Catalog = {
  contentVersion: string;
  coreContentVersion: string | null;
  topicContentVersion: string | null;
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

type LayerSchema<T> = { safeParse: (raw: unknown) => { success: true; data: T } | { success: false } };

function loadLayer<T extends { deck_content_version: string }>(
  name: "core" | "topics",
  schema: LayerSchema<T>,
  raw: unknown,
  deckVersion: string | undefined,
  problems: string[],
): T | null {
  if (raw === undefined) return null;
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    problems.push(`${name} layer invalid`);
    return null;
  }
  if (parsed.data.deck_content_version !== deckVersion) {
    problems.push(`${name} layer deck_content_version ${parsed.data.deck_content_version} != ${deckVersion}`);
    return null;
  }
  return parsed.data;
}

const isOptionalLayerProblem = (p: string) =>
  p === "vi layer invalid" || p.startsWith("core layer") || p.startsWith("topics layer");
const isTopicKey = (topic: string): topic is TopicKey => (TOPIC_KEYS as readonly string[]).includes(topic);

/** Đoạn theo chủ đề cho đúng chiều; chủ đề `general` hoặc đoạn thiếu → `null` (dùng nghĩa chung). */
export function topicMeaningFor(card: TarotCard, topic: string, orientation: Orientation): string | null {
  if (!card.topicMeanings || !isTopicKey(topic)) return null;
  return card.topicMeanings[topic][orientation];
}

/** Nghĩa chung hiện đại theo chiều: chỉ trả khi có cả keywords lẫn meaning (không trộn với Waite). */
export function coreFor(card: TarotCard, orientation: Orientation): { keywords: string[]; meaning: string } | null {
  const keywords = card.core?.keywords[orientation];
  const meaning = card.core?.meaning[orientation];
  return keywords && meaning ? { keywords, meaning } : null;
}

export type CatalogLayers = { core?: unknown; topics?: unknown };

export function createCatalog(rawCards: unknown, rawVi: unknown, layers: CatalogLayers = {}): Catalog {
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
        core: null,
        coreContentVersion: null,
        topicMeanings: null,
        topicContentVersion: null,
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

  const deckVersion = versions.size === 1 ? cards[0].contentVersion : undefined;
  const core = loadLayer("core", coreLayerSchema, layers.core, deckVersion, problems);
  const topics = loadLayer("topics", topicsLayerSchema, layers.topics, deckVersion, problems);
  for (const card of cards) {
    const c = core?.cards[card.slug];
    if (core && c) {
      card.core = { keywords: c.keywords, meaning: c.meaning, imagery: c.imagery };
      card.coreContentVersion = core.content_version;
    }
    const t = topics?.cards[card.slug];
    if (topics && t) {
      card.topicMeanings = { love: t.love, career: t.career, finance: t.finance, family: t.family };
      card.topicContentVersion = topics.content_version;
    }
  }

  return {
    contentVersion: cards[0]?.contentVersion ?? "unknown",
    coreContentVersion: core?.content_version ?? null,
    topicContentVersion: topics?.content_version ?? null,
    isComplete: problems.filter((p) => !isOptionalLayerProblem(p)).length === 0,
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
