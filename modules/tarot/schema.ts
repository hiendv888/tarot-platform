// Implements: FR-DECK-008, FR-DECK-006
// Schema của dataset do crawler xuất (data/tarot/deck.json, data/tarot/i18n/vi.json).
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
  interpretations: z.record(z.string(), z.string()).optional(),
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

export type RawCard = z.infer<typeof rawCardSchema>;
export type ViLayer = z.infer<typeof viLayerSchema>;
