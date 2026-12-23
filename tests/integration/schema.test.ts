// Implements: FR-OPS-004, FR-DRAW-009, FR-HIST-006, NFR-SEC-006, FR-READ-020, FR-ANA-003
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

  it("keeps an optional context on readings, null by default (FR-READ-020)", async () => {
    const { reading } = await newReading();
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).context).toBeNull();
    const user = await db.user.create({ data: {} });
    const withContext = await db.reading.create({
      data: { userId: user.id, question: "q?", context: "bối cảnh", topic: "love", spreadType: "one_card", spreadVersion: 1, contentVersion: "t" },
    });
    expect(withContext.context).toBe("bối cảnh");
  });

  it("reading_feedback: one rating in {-1, 1} per reading, cascaded from readings and users (FR-ANA-003)", async () => {
    const { user, reading } = await newReading();
    const fb = { readingId: reading.id, userId: user.id, promptVersion: "interpretation-v2", model: "m" };
    for (const rating of [0, 2, -2]) await expect(db.readingFeedback.create({ data: { ...fb, rating } })).rejects.toThrow();
    const up = await db.readingFeedback.create({ data: { ...fb, rating: 1 } });
    expect(up.createdAt).toBeInstanceOf(Date);
    expect(up.updatedAt).toBeInstanceOf(Date);
    await expect(db.readingFeedback.create({ data: { ...fb, rating: -1 } })).rejects.toThrow();
    // Gửi lại = cập nhật đúng một dòng theo reading_id.
    await db.readingFeedback.upsert({ where: { readingId: reading.id }, update: { rating: -1 }, create: { ...fb, rating: -1 } });
    expect(await db.readingFeedback.findMany({ where: { readingId: reading.id }, select: { rating: true } })).toEqual([{ rating: -1 }]);

    await db.reading.delete({ where: { id: reading.id } });
    expect(await db.readingFeedback.count({ where: { id: up.id } })).toBe(0);

    const second = await newReading();
    await db.readingFeedback.create({ data: { readingId: second.reading.id, userId: second.user.id, rating: 1, promptVersion: "p", model: "m" } });
    await db.user.delete({ where: { id: second.user.id } });
    expect(await db.readingFeedback.count()).toBe(0);
  });

  it("enables row level security on every public table incl. _prisma_migrations (Supabase Data API)", async () => {
    const rows = await db.$queryRaw<{ relname: string; relrowsecurity: boolean }[]>`
      SELECT c.relname, c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'`;
    expect(rows.length).toBeGreaterThanOrEqual(10);
    expect(rows.map((r) => r.relname)).toContain("_prisma_migrations");
    expect(rows.map((r) => r.relname)).toContain("reading_feedback");
    expect(rows.filter((r) => !r.relrowsecurity).map((r) => r.relname)).toEqual([]);
    const policies = await db.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint AS n FROM pg_policies WHERE schemaname = 'public'`;
    expect(Number(policies[0].n)).toBe(0);
  });

  it("grants nothing on public tables to the Supabase API roles anon/authenticated", async () => {
    // Global setup tạo role anon/authenticated (như Supabase) trước khi migrate, nên migration revoke được kiểm thật.
    const leaks = await db.$queryRaw<{ role: string; relname: string }[]>`
      SELECT r.rolname AS role, c.relname
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      CROSS JOIN (SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated')) r
      WHERE n.nspname = 'public' AND c.relkind = 'r'
        AND (has_table_privilege(r.rolname, c.oid, 'SELECT') OR has_table_privilege(r.rolname, c.oid, 'INSERT')
          OR has_table_privilege(r.rolname, c.oid, 'UPDATE') OR has_table_privilege(r.rolname, c.oid, 'DELETE'))`;
    const roles = await db.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint AS n FROM pg_roles WHERE rolname IN ('anon', 'authenticated')`;
    expect(Number(roles[0].n)).toBe(2);
    expect(leaks).toEqual([]);
  });
});
