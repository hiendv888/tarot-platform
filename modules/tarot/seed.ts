// Implements: FR-DECK-007
// Upsert 78 lá vào tarot_cards theo id, idempotent; tarot_cards là FK cho reading_cards.
// Build Vercel có thể chạy xa region DB (latency cao): bỏ qua khi deck đã đúng content_version, và dùng
// interactive transaction có timeout tường minh thay cho batch transaction (timeout mặc định 5 s).
import type { PrismaClient } from "@/generated/prisma/client";
import { requireComplete, type Catalog } from "./catalog";

export const SEED_TRANSACTION_TIMEOUT_MS = 120_000;

export type SeedResult = { cards: number; skipped: boolean };

export async function seedDeck(db: PrismaClient, catalog: Catalog): Promise<SeedResult> {
  const complete = requireComplete(catalog);
  const current = await db.tarotCard.count({
    where: { id: { in: complete.cards.map((c) => c.id) }, contentVersion: complete.contentVersion },
  });
  if (current === complete.cards.length) return { cards: current, skipped: true };

  await db.$transaction(
    async (tx) => {
      for (const c of complete.cards) {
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
        await tx.tarotCard.upsert({ where: { id: c.id }, create: { id: c.id, ...data }, update: data });
      }
    },
    { timeout: SEED_TRANSACTION_TIMEOUT_MS, maxWait: 20_000 },
  );
  return { cards: complete.cards.length, skipped: false };
}
