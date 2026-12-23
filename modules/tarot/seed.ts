// Implements: FR-DECK-007
// Upsert 78 lá vào tarot_cards theo id, idempotent; tarot_cards là FK cho reading_cards.
import type { PrismaClient } from "@/generated/prisma/client";
import { requireComplete, type Catalog } from "./catalog";

export async function seedDeck(db: PrismaClient, catalog: Catalog): Promise<number> {
  const complete = requireComplete(catalog);
  await db.$transaction(
    complete.cards.map((c) => {
      const data = {
        slug: c.slug,
        nameEn: c.nameEn,
        nameVi: c.nameVi,
        arcana: c.arcana,
        suit: c.suit,
        number: c.number,
        imageUrl: c.image,
        thumbUrl: c.thumb,
        keywords: c.keywords,
        meanings: c.meaning,
        description: c.description,
        sourceReference: c.sourceReference,
        contentVersion: c.contentVersion,
      };
      return db.tarotCard.upsert({ where: { id: c.id }, create: { id: c.id, ...data }, update: data });
    }),
  );
  return complete.cards.length;
}
