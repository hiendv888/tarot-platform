// Implements: FR-DECK-007
import { afterAll, describe, expect, it } from "vitest";
import { seedDeck } from "@/modules/tarot/seed";
import { getCatalog } from "@/modules/tarot";
import { closeDb, testDb } from "@/tests/helpers/db";

afterAll(closeDb);

describe("seed deck", () => {
  it("upserts 78 cards idempotently with the content version", async () => {
    const db = testDb();
    await seedDeck(db, getCatalog());
    await seedDeck(db, getCatalog());
    const rows = await db.tarotCard.findMany({ where: { id: { not: { startsWith: "schema_" } } } });
    expect(rows).toHaveLength(78);
    expect(new Set(rows.map((r) => r.contentVersion))).toEqual(new Set([getCatalog().contentVersion]));
    const fool = rows.find((r) => r.slug === "the-fool")!;
    expect(fool.nameVi).toBe("Chàng Khờ");
    expect((fool.meanings as { upright: string }).upright).toContain("Folly");
  });
});
