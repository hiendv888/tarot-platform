// Implements: FR-OPS-004, FR-DRAW-009, FR-HIST-006, NFR-SEC-006
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, resetDb, testDb } from "@/tests/helpers/db";

const db = testDb();

async function seedCard(id: string) {
  await db.tarotCard.upsert({
    where: { id },
    update: {},
    create: {
      id, slug: `test-${id}`, nameEn: id, nameVi: id, arcana: "major", number: 0,
      imageUrl: "/x.webp", thumbUrl: "/t.webp", keywords: {}, meanings: {}, description: "", sourceReference: {},
      contentVersion: "test",
    },
  });
}

async function newReading() {
  const user = await db.user.create({ data: {} });
  const reading = await db.reading.create({
    data: { userId: user.id, question: "q?", topic: "general", spreadType: "three_cards", spreadVersion: 1, contentVersion: "test" },
  });
  return { user, reading };
}

beforeEach(async () => {
  await resetDb(db);
  await seedCard("schema_a");
  await seedCard("schema_b");
});
afterAll(async () => {
  await db.tarotCard.deleteMany({ where: { id: { in: ["schema_a", "schema_b"] } } });
  await closeDb();
});

describe("schema constraints", () => {
  it("rejects the same card twice in one reading", async () => {
    const { reading } = await newReading();
    await db.readingCard.create({ data: { readingId: reading.id, cardId: "schema_a", position: "past", orientation: "upright", displayOrder: 0, snapshot: {} } });
    await expect(
      db.readingCard.create({ data: { readingId: reading.id, cardId: "schema_a", position: "present", orientation: "upright", displayOrder: 1, snapshot: {} } }),
    ).rejects.toThrow();
  });

  it("rejects an orientation outside upright/reversed", async () => {
    const { reading } = await newReading();
    await expect(
      db.readingCard.create({ data: { readingId: reading.id, cardId: "schema_a", position: "past", orientation: "sideways", displayOrder: 0, snapshot: {} } }),
    ).rejects.toThrow();
  });

  it("rejects an unknown spread type and message role", async () => {
    const user = await db.user.create({ data: {} });
    await expect(
      db.reading.create({ data: { userId: user.id, question: "q", topic: "general", spreadType: "five_cards", spreadVersion: 1, contentVersion: "t" } }),
    ).rejects.toThrow();
    await expect(db.conversationMessage.create({ data: { userId: user.id, role: "system", content: "x" } })).rejects.toThrow();
  });

  it("deleting a user hard-deletes content and detaches ai_requests", async () => {
    const { user, reading } = await newReading();
    await db.readingCard.create({ data: { readingId: reading.id, cardId: "schema_b", position: "past", orientation: "reversed", displayOrder: 0, snapshot: {} } });
    await db.conversationMessage.create({ data: { userId: user.id, readingId: reading.id, role: "user", content: "q?" } });
    await db.userSession.create({ data: { userId: user.id, tokenHash: "a".repeat(64), expiresAt: new Date(Date.now() + 1000) } });
    const ai = await db.aiRequest.create({
      data: { readingId: reading.id, userId: user.id, requestType: "initial_interpretation", attempt: 1, promptVersion: "p", model: "m", latencyMs: 1, status: "SUCCEEDED" },
    });
    await db.user.delete({ where: { id: user.id } });
    expect(await db.reading.count({ where: { id: reading.id } })).toBe(0);
    expect(await db.readingCard.count({ where: { readingId: reading.id } })).toBe(0);
    expect(await db.conversationMessage.count({ where: { readingId: reading.id } })).toBe(0);
    expect(await db.userSession.count({ where: { userId: user.id } })).toBe(0);
    const left = await db.aiRequest.findUniqueOrThrow({ where: { id: ai.id } });
    expect(left.userId).toBeNull();
    expect(left.readingId).toBeNull();
  });

  it("allows only one daily reading per user per date", async () => {
    const user = await db.user.create({ data: {} });
    const data = { userId: user.id, question: "q", topic: "general", spreadType: "one_card", spreadVersion: 1, contentVersion: "t", isDaily: true, dailyDate: new Date("2026-12-23") };
    await db.reading.create({ data });
    await expect(db.reading.create({ data })).rejects.toThrow();
  });

  it("enables row level security on every public table (Supabase Data API)", async () => {
    const rows = await db.$queryRaw<{ relname: string; relrowsecurity: boolean }[]>`
      SELECT c.relname, c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> '_prisma_migrations'`;
    expect(rows.length).toBeGreaterThanOrEqual(8);
    expect(rows.filter((r) => !r.relrowsecurity).map((r) => r.relname)).toEqual([]);
    const policies = await db.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint AS n FROM pg_policies WHERE schemaname = 'public'`;
    expect(Number(policies[0].n)).toBe(0);
  });
});
