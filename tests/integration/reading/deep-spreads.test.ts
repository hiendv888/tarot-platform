// Implements: FR-DRAW-010, FR-DRAW-011 — tạo reading spread chuyên sâu trên DB thật; CHECK constraint theo danh sách mới.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createReading } from "@/modules/reading/reading-service";
import { SPREAD_CONFIG } from "@/modules/reading/spread-config";
import { closeDb, resetDb, testDb } from "@/tests/helpers/db";

const db = testDb();

beforeEach(() => resetDb(db));
afterAll(closeDb);

async function newUser() {
  return db.user.create({ data: {} });
}

describe("deep spreads", () => {
  it.each(["crossroads", "celtic_cross", "relationship", "untangle", "week_ahead", "five_cards"] as const)(
    "creates a %s reading with the configured positions in order",
    async (spread) => {
      const user = await newUser();
      const dto = await createReading(db, { userId: user.id, ip: "203.0.113.50", question: "Tôi nên chọn hướng nào?", topic: "career", spreadType: spread });
      const config = SPREAD_CONFIG[spread];
      expect(dto.cards).toHaveLength(config.cardCount);
      expect(dto.cards.map((c) => c.position)).toEqual(config.positions.map((p) => p.key));
      expect(dto.cards.map((c) => c.position_label)).toEqual(config.positions.map((p) => p.label));
      expect(new Set(dto.cards.map((c) => c.card_id)).size).toBe(config.cardCount);
      const row = await db.reading.findUniqueOrThrow({ where: { id: dto.id } });
      expect(row.spreadType).toBe(spread);
      expect(row.spreadVersion).toBe(2);
    },
  );

  it("the database still rejects an unknown spread type", async () => {
    const user = await newUser();
    await expect(
      db.reading.create({ data: { userId: user.id, question: "q", topic: "general", spreadType: "custom", spreadVersion: 2, contentVersion: "t" } }),
    ).rejects.toThrow();
  });
});
