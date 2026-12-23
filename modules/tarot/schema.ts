// Implements: FR-DECK-008, FR-DECK-006, FR-DECK-009, FR-DECK-014
// Schema của dataset do crawler xuất (data/tarot/deck.json, data/tarot/i18n/vi.json) và hai lớp nội dung do LLM
// soạn + LLM duyệt (FR-DECK-013): nghĩa chung hiện đại + mô tả hình (interpretations/core.json) và ý nghĩa
// theo chủ đề (interpretations/topics.json).
import { z } from "zod";

const nonEmpty = z.string().trim().min(1);
const orientationPair = <T extends z.ZodType>(item: T) => z.object({ upright: item, reversed: item });

export const rawCardSchema = z.object({
  id: z.string().regex(/^(major_\d{2}|(wands|cups|swords|pentacles)_\d{2})$/),
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  name_en: nonEmpty,
  arcana: z.enum(["major", "minor"]),
  suit: z.enum(["wands", "cups", "swords", "pentacles"]).nullable(),
  number: z.number().int().min(0).max(21),
  keywords: orientationPair(z.array(nonEmpty)),
  meaning: orientationPair(nonEmpty),
  description: z.string(),
  image: z.string().startsWith("/tarot/"),
  thumb: z.string().startsWith("/tarot/"),
  image_source: z.string(),
  image_license: z.string(),
  source_reference: z.object({
    title: z.string(),
    author: z.string(),
    year: z.number().int(),
    url: z.string(),
    license: z.string(),
    section: z.string().optional(),
  }),
  content_version: nonEmpty,
});

export const viLayerSchema = z.object({
  content_version: z.string(),
  review_status: z.enum(["draft", "approved"]),
  translator: z.string().optional(),
  cards: z.record(
    z.string(),
    z.object({
      name_vi: nonEmpty,
      keywords_vi: orientationPair(z.array(nonEmpty)),
      meaning_vi: orientationPair(nonEmpty),
    }),
  ),
});

const layerPassage = z.string().trim().min(1).nullable();
const layerHeader = {
  content_version: nonEmpty,
  deck_content_version: nonEmpty,
  review_status: z.enum(["llm-reviewed", "approved"]),
  provenance: z.object({ generator_model: nonEmpty, reviewer_model: nonEmpty, authoring_prompt: nonEmpty }),
};

export const TOPIC_KEYS = ["love", "career", "finance", "family"] as const;

export const topicsLayerSchema = z.object({
  ...layerHeader,
  topics: z.tuple([z.literal("love"), z.literal("career"), z.literal("finance"), z.literal("family")]),
  cards: z.record(
    z.string(),
    z.object({
      love: orientationPair(layerPassage),
      career: orientationPair(layerPassage),
      finance: orientationPair(layerPassage),
      family: orientationPair(layerPassage),
    }),
  ),
});

export const coreLayerSchema = z.object({
  ...layerHeader,
  cards: z.record(
    z.string(),
    z.object({
      keywords: orientationPair(z.array(nonEmpty).min(1).nullable()),
      meaning: orientationPair(layerPassage),
      imagery: layerPassage,
    }),
  ),
});

export type RawCard = z.infer<typeof rawCardSchema>;
export type ViLayer = z.infer<typeof viLayerSchema>;
export type TopicsLayer = z.infer<typeof topicsLayerSchema>;
export type CoreLayer = z.infer<typeof coreLayerSchema>;
