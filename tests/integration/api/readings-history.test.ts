// Implements: FR-HIST-001, FR-HIST-002, FR-HIST-003, FR-HIST-005, FR-HIST-006, FR-READ-020, FR-ANA-003
// History API trên PostgreSQL thật, test hai-user (R9): reading của người khác và id không tồn tại cho
// 404 giống hệt nhau; xoá là xoá cứng (R5); xem chi tiết không gọi AI (R6).
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ai = vi.hoisted(() => ({ getProvider: vi.fn() }));

vi.mock("next/headers", async () => (await import("@/tests/helpers/cookies")).nextHeadersMock);
vi.mock("@/lib/db", async () => ({ getDb: (await import("@/tests/helpers/db")).testDb }));
vi.mock("@/modules/ai/provider-factory", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/ai/provider-factory")>()),
  getProvider: ai.getProvider,
}));

import { DELETE as deleteRoute, GET as detailRoute } from "@/app/api/v1/readings/[id]/route";
import { GET as messagesRoute } from "@/app/api/v1/readings/[id]/messages/route";
import { GET as listRoute, POST as createRoute } from "@/app/api/v1/readings/route";
import { POST as postSession } from "@/app/api/v1/session/route";
import { resetConfigCache } from "@/lib/config";
import type { Topic } from "@/modules/reading/schemas";
import { buildSnapshot } from "@/modules/reading/snapshot";
import { SPREAD_CONFIG, type SpreadType } from "@/modules/reading/spread-config";
import { getCatalog } from "@/modules/tarot";
import { closeDb, resetDb, testDb, TEST_DATABASE_URL } from "@/tests/helpers/db";
import { callRoute } from "@/tests/helpers/route";

const db = testDb();
const SECRET = "lane-e-history-test-secret-0123456789abcdef";
const ENV_KEYS = ["ANONYMOUS_SESSION_SECRET", "DATABASE_URL"] as const;
const savedEnv: Record<string, string | undefined> = {};

type ListBody = {
  readings: { id: string; topic: string; question: string; created_at: string; cards: Record<string, unknown>[] }[];
  next_cursor: string | null;
};
type DetailBody = {
  reading: { id: string; question: string; context: string | null; status: string; interpretation: unknown; cards: { card_id: string; meaning: string }[] };
};
type MessagesBody = { messages: { id: string; role: string; content: string; created_at: string }[] };

async function newSession(ip: string) {
  const r = await callRoute(postSession, { method: "POST", path: "/api/v1/session", ip });
  const body = (await r.json()) as { user: { id: string } };
  return { sid: r.sessionCookie!.value, id: body.user.id };
}

const detail = (id: string, sid?: string) => callRoute(detailRoute, { method: "GET", path: `/api/v1/readings/${id}`, sid, params: { id } });
const remove = (id: string, sid?: string) => callRoute(deleteRoute, { method: "DELETE", path: `/api/v1/readings/${id}`, sid, params: { id } });
const messages = (id: string, sid?: string) =>
  callRoute(messagesRoute, { method: "GET", path: `/api/v1/readings/${id}/messages`, sid, params: { id } });
const list = (query: string, sid?: string) => callRoute(listRoute, { method: "GET", path: `/api/v1/readings${query}`, sid });

let seq = 0;
/** Reading đúng shape service tạo (snapshot thật từ catalog), với created_at chủ động để test thứ tự. */
async function seedReading(
  userId: string,
  opts: { topic?: string; createdAt?: Date; question?: string; context?: string; spread?: SpreadType; status?: "PENDING" | "COMPLETED" } = {},
) {
  const spread = opts.spread ?? "one_card";
  const catalog = getCatalog();
  const offset = seq++ % (catalog.cards.length - 3);
  const cards = SPREAD_CONFIG[spread].positions.map((p, i) => {
    const card = catalog.cards[offset + i];
    const drawn = { cardId: card.id, position: p.key, orientation: (i % 2 === 0 ? "upright" : "reversed") as "upright" | "reversed", displayOrder: i };
    return { ...drawn, snapshot: buildSnapshot(card, drawn, spread, (opts.topic ?? "general") as Topic) };
  });
  return db.reading.create({
    data: {
      userId,
      question: opts.question ?? `Câu hỏi riêng tư số ${seq}?`,
      context: opts.context ?? null,
      topic: opts.topic ?? "general",
      spreadType: spread,
      spreadVersion: 1,
      contentVersion: catalog.contentVersion,
      status: opts.status ?? "PENDING",
      interpretation: opts.status === "COMPLETED" ? { summary: "Tóm tắt", advice: "Lời khuyên" } : undefined,
      ...(opts.createdAt ? { createdAt: opts.createdAt } : {}),
      cards: { create: cards },
    },
  });
}

async function seedConversation(userId: string, readingId: string) {
  const t1 = new Date("2026-12-23T08:00:00.000Z");
  const t2 = new Date("2026-12-23T08:05:00.000Z");
  // Chèn lệch thứ tự để kết quả không phụ thuộc thứ tự insert.
  await db.conversationMessage.createMany({
    data: [
      { userId, readingId, role: "assistant", content: "Trả lời tiếp", idempotencyKey: "k2", createdAt: t2 },
      { userId, readingId, role: "assistant", content: "Luận giải", idempotencyKey: null, createdAt: t1 },
      { userId, readingId, role: "user", content: "Hỏi tiếp?", idempotencyKey: "k2", createdAt: t2 },
      { userId, readingId, role: "user", content: "Câu hỏi gốc?", idempotencyKey: null, createdAt: t1 },
    ],
  });
  await db.aiRequest.create({
    data: { readingId, userId, requestType: "initial_interpretation", attempt: 1, promptVersion: "p1", model: "fake", latencyMs: 5, status: "SUCCEEDED" },
  });
}

async function snapshotOf(readingId: string) {
  return {
    reading: await db.reading.findUnique({ where: { id: readingId } }),
    cards: await db.readingCard.findMany({ where: { readingId }, orderBy: { displayOrder: "asc" } }),
    messages: await db.conversationMessage.findMany({ where: { readingId }, orderBy: { id: "asc" } }),
    aiRequests: await db.aiRequest.findMany({ where: { readingId }, orderBy: { id: "asc" } }),
  };
}

beforeEach(async () => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  process.env.ANONYMOUS_SESSION_SECRET = SECRET;
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  resetConfigCache();
  ai.getProvider.mockReset();
  seq = 0;
  await resetDb(db);
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  resetConfigCache();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await resetDb(db);
  await closeDb();
});

describe("history api", () => {
  it("returns the owner's reading created via POST /readings, 3 times, without calling the AI provider", async () => {
    const created = await callRoute(createRoute, {
      method: "POST",
      path: "/api/v1/readings",
      body: { question: "Sự nghiệp của tôi?", topic: "career", spread_type: "three_cards" },
    });
    const sid = created.sessionCookie!.value;
    const { reading } = ({ reading: await created.json() }) as DetailBody;
    for (let i = 0; i < 3; i++) {
      const r = await detail(reading.id, sid);
      expect(r.status).toBe(200);
      expect(r.res.headers.get("cache-control")).toBe("private, no-store");
      expect(await r.json()).toEqual(reading);
    }
    expect(ai.getProvider).not.toHaveBeenCalled();
    expect(await db.aiRequest.count()).toBe(0);
  });

  it("returns a stored interpretation as-is for a completed reading", async () => {
    const a = await newSession("198.51.100.60");
    const r = await seedReading(a.id, { status: "COMPLETED", spread: "three_cards" });
    const body = ({ reading: await (await detail(r.id, a.sid)).json() }) as DetailBody;
    expect(body.reading.status).toBe("completed");
    expect(body.reading.interpretation).toEqual({ summary: "Tóm tắt", advice: "Lời khuyên" });
    expect(body.reading.cards).toHaveLength(3);
    expect(ai.getProvider).not.toHaveBeenCalled();
  });

  it("answers B's GET/DELETE/messages on A's reading with a 404 identical to a random UUID and leaves A untouched (TC05)", async () => {
    const a = await newSession("198.51.100.61");
    const b = await newSession("198.51.100.62");
    const r = await seedReading(a.id, { spread: "three_cards", status: "COMPLETED" });
    await seedConversation(a.id, r.id);
    const before = await snapshotOf(r.id);
    const ghost = randomUUID();

    for (const call of [detail, remove, messages]) {
      const theirs = await call(r.id, b.sid);
      const missing = await call(ghost, b.sid);
      expect(theirs.status).toBe(404);
      expect(missing.status).toBe(404);
      expect(theirs.text).toBe(missing.text);
      expect(JSON.parse(theirs.text)).toEqual({ error: { code: "NOT_FOUND", message: "Không tìm thấy." } });
    }
    expect(await snapshotOf(r.id)).toEqual(before);
    expect((await detail(r.id, a.sid)).status).toBe(200);
  });

  it("treats a non-UUID id as not found for the owner too", async () => {
    const a = await newSession("198.51.100.63");
    await seedReading(a.id);
    const ghost = (await detail(randomUUID(), a.sid)).text;
    for (const call of [detail, remove, messages]) {
      for (const id of ["abc", "1 OR 1=1", "%27"]) {
        const r = await call(id, a.sid);
        expect(r.status).toBe(404);
        expect(r.text).toBe(ghost);
      }
    }
    expect(await db.reading.count()).toBe(1);
  });

  it("without a session: detail/messages/delete are 404 and the list is empty", async () => {
    const a = await newSession("198.51.100.64");
    const r = await seedReading(a.id);
    expect((await detail(r.id)).status).toBe(404);
    expect((await messages(r.id)).status).toBe(404);
    expect((await remove(r.id)).status).toBe(404);
    const l = await list("");
    expect(l.status).toBe(200);
    expect(await l.json()).toEqual({ readings: [], next_cursor: null });
    expect(l.sessionCookie).toBeUndefined();
    expect(await db.reading.count()).toBe(1);
  });

  it("paginates 25 readings as 20 + cursor then 5 + null, newest first with a stable tie-break", async () => {
    const a = await newSession("198.51.100.65");
    const base = Date.parse("2026-12-20T00:00:00.000Z");
    const seeded = [];
    // Từng cặp reading trùng created_at — ranh giới trang rơi đúng vào một cặp trùng.
    for (let i = 0; i < 25; i++) seeded.push(await seedReading(a.id, { createdAt: new Date(base + Math.floor(i / 2) * 1000) }));
    const expected = [...seeded]
      .sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime() || (x.id < y.id ? 1 : -1))
      .map((r) => r.id);

    const p1 = await list("?limit=20", a.sid);
    expect(p1.status).toBe(200);
    expect(p1.res.headers.get("cache-control")).toBe("private, no-store");
    const b1 = (await p1.json()) as ListBody;
    expect(b1.readings.map((r) => r.id)).toEqual(expected.slice(0, 20));
    expect(b1.next_cursor).toEqual(expect.any(String));

    const b2 = (await (await list(`?limit=20&cursor=${b1.next_cursor}`, a.sid)).json()) as ListBody;
    expect(b2.readings.map((r) => r.id)).toEqual(expected.slice(20));
    expect(b2.next_cursor).toBeNull();

    // Mặc định limit = 20.
    expect(((await (await list("", a.sid)).json()) as ListBody).readings).toHaveLength(20);
  });

  it("filters by topic and supports oldest-first order", async () => {
    const a = await newSession("198.51.100.66");
    const base = Date.parse("2026-12-21T00:00:00.000Z");
    const topics = ["love", "career", "love", "general", "love", "career"];
    const seeded = [];
    for (const [i, topic] of topics.entries()) seeded.push(await seedReading(a.id, { topic, createdAt: new Date(base + i * 60_000) }));
    const love = seeded.filter((r) => r.topic === "love");

    const p1 = (await (await list("?topic=love&limit=2", a.sid)).json()) as ListBody;
    expect(p1.readings.map((r) => r.id)).toEqual([love[2].id, love[1].id]);
    const p2 = (await (await list(`?topic=love&limit=2&cursor=${p1.next_cursor}`, a.sid)).json()) as ListBody;
    expect(p2.readings.map((r) => r.id)).toEqual([love[0].id]);
    expect(p2.next_cursor).toBeNull();

    const asc = (await (await list("?order=asc&limit=4", a.sid)).json()) as ListBody;
    expect(asc.readings.map((r) => r.id)).toEqual(seeded.slice(0, 4).map((r) => r.id));
    const asc2 = (await (await list(`?order=asc&limit=4&cursor=${asc.next_cursor}`, a.sid)).json()) as ListBody;
    expect(asc2.readings.map((r) => r.id)).toEqual(seeded.slice(4).map((r) => r.id));
    expect(asc2.next_cursor).toBeNull();
  });

  it("rejects invalid list queries with 400 VALIDATION_ERROR", async () => {
    const a = await newSession("198.51.100.67");
    for (const q of ["?limit=51", "?limit=0", "?topic=health", "?cursor=abc", "?order=sideways"]) {
      const r = await list(q, a.sid);
      expect(r.status).toBe(400);
      expect(((await r.json()) as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
    }
  });

  it("lists only the caller's readings as light items", async () => {
    const a = await newSession("198.51.100.68");
    const b = await newSession("198.51.100.69");
    const mine = await seedReading(a.id, { question: "Ư".repeat(300), spread: "three_cards", status: "COMPLETED" });
    await seedReading(b.id);
    const body = (await (await list("", a.sid)).json()) as ListBody;
    expect(body.readings.map((r) => r.id)).toEqual([mine.id]);
    const item = body.readings[0] as Record<string, unknown> & ListBody["readings"][number];
    expect(Array.from(item.question)).toHaveLength(120);
    expect(item).not.toHaveProperty("interpretation");
    expect(item.cards).toHaveLength(3);
    for (const c of item.cards) {
      expect(c).toHaveProperty("thumb");
      expect(c).not.toHaveProperty("meaning");
      expect(c).not.toHaveProperty("image");
    }
    // B không thấy reading của A dù gửi user_id của A trên query.
    const forB = (await (await list(`?user_id=${a.id}`, b.sid)).json()) as ListBody;
    expect(forB.readings.map((r) => r.id)).not.toContain(mine.id);
    expect(forB.readings).toHaveLength(1);
  });

  it("returns messages oldest first, user before assistant at the same instant", async () => {
    const a = await newSession("198.51.100.70");
    const r = await seedReading(a.id, { status: "COMPLETED" });
    await seedConversation(a.id, r.id);
    const res = await messages(r.id, a.sid);
    expect(res.status).toBe(200);
    expect(res.res.headers.get("cache-control")).toBe("private, no-store");
    const body = (await res.json()) as MessagesBody;
    expect(body.messages.map((m) => [m.role, m.content])).toEqual([
      ["user", "Câu hỏi gốc?"],
      ["assistant", "Luận giải"],
      ["user", "Hỏi tiếp?"],
      ["assistant", "Trả lời tiếp"],
    ]);
    expect(Object.keys(body.messages[0]).sort()).toEqual(["content", "created_at", "id", "role"]);
    const empty = await seedReading(a.id);
    expect(await (await messages(empty.id, a.sid)).json()).toEqual({ messages: [] });
  });

  it("hard-deletes a reading with its cards and messages and unlinks ai_requests (TC09)", async () => {
    const a = await newSession("198.51.100.71");
    const r = await seedReading(a.id, { spread: "three_cards", status: "COMPLETED" });
    const other = await seedReading(a.id, { spread: "three_cards" });
    await seedConversation(a.id, r.id);
    const aiBefore = await db.aiRequest.count();

    const res = await remove(r.id, a.sid);
    expect(res.status).toBe(204);
    expect(res.text).toBe("");
    expect(await db.reading.count({ where: { id: r.id } })).toBe(0);
    expect(await db.readingCard.count({ where: { readingId: r.id } })).toBe(0);
    expect(await db.conversationMessage.count({ where: { readingId: r.id } })).toBe(0);
    expect(await db.aiRequest.count({ where: { readingId: r.id } })).toBe(0);
    // Số liệu chi phí giữ lại, không còn trỏ tới reading.
    expect(await db.aiRequest.count()).toBe(aiBefore);
    expect(await db.aiRequest.count({ where: { readingId: null } })).toBe(aiBefore);

    expect(await db.readingCard.count({ where: { readingId: other.id } })).toBe(3);
    expect((await detail(r.id, a.sid)).status).toBe(404);
    expect((await remove(r.id, a.sid)).status).toBe(404);
  });

  it("returns the context in the detail to the owner only and never in the history list (FR-READ-020)", async () => {
    const CONTEXT = "Chúng tôi quen nhau ba năm, gần đây hay cãi nhau vì chuyện tiền bạc.";
    const created = await callRoute(createRoute, {
      method: "POST",
      path: "/api/v1/readings",
      ip: "198.51.100.80",
      body: { question: "Tình cảm của chúng tôi sẽ ra sao?", topic: "love", spread_type: "three_cards", context: CONTEXT },
    });
    expect(created.status).toBe(201);
    const sid = created.sessionCookie!.value;
    const { reading } = ({ reading: await created.json() }) as DetailBody;
    const plain = await seedReading((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).userId);

    const mine = ({ reading: await (await detail(reading.id, sid)).json() }) as DetailBody;
    expect(mine.reading.context).toBe(CONTEXT);
    expect(mine.reading.question).toBe("Tình cảm của chúng tôi sẽ ra sao?");
    expect((({ reading: await (await detail(plain.id, sid)).json() }) as DetailBody).reading.context).toBeNull();

    // User B: 404 giống hệt id không tồn tại, không lộ bối cảnh (R9).
    const b = await newSession("198.51.100.81");
    const theirs = await detail(reading.id, b.sid);
    const ghost = await detail(randomUUID(), b.sid);
    expect(theirs.status).toBe(404);
    expect(theirs.text).toBe(ghost.text);
    expect(theirs.text).not.toContain("tiền bạc");

    // Danh sách lịch sử là phần tử nhẹ: không có context (R5).
    const res = await list("", sid);
    const body = (await res.json()) as ListBody;
    expect(body.readings.map((r) => r.id).sort()).toEqual([reading.id, plain.id].sort());
    for (const item of body.readings) expect(item).not.toHaveProperty("context");
    expect(JSON.stringify(body)).not.toContain("tiền bạc");
    expect(ai.getProvider).not.toHaveBeenCalled();
  });

  it("hard-deletes the reading's feedback together with the reading, leaving other feedback (FR-ANA-003)", async () => {
    const a = await newSession("198.51.100.82");
    const r = await seedReading(a.id, { status: "COMPLETED", context: "Bối cảnh riêng tư." });
    const other = await seedReading(a.id, { status: "COMPLETED" });
    await db.readingFeedback.createMany({
      data: [
        { readingId: r.id, userId: a.id, rating: 1, promptVersion: "interpretation-v2", model: "fake" },
        { readingId: other.id, userId: a.id, rating: -1, promptVersion: "interpretation-v2", model: "fake" },
      ],
    });

    expect((await remove(r.id, a.sid)).status).toBe(204);
    expect(await db.reading.count({ where: { id: r.id } })).toBe(0);
    expect(await db.readingFeedback.count({ where: { readingId: r.id } })).toBe(0);
    expect(await db.readingFeedback.count({ where: { readingId: other.id } })).toBe(1);
  });

  // Review m5 (R5): idempotency_key mang id reading (và có thể là chuỗi client tự đặt) — không được sống sót sau xoá.
  it("clears idempotency_key on the detached ai_requests of the deleted reading only", async () => {
    const a = await newSession("198.51.100.72");
    const r = await seedReading(a.id, { status: "COMPLETED" });
    const other = await seedReading(a.id, { status: "COMPLETED" });
    const row = (readingId: string, idempotencyKey: string, requestType: "initial_interpretation" | "follow_up") => ({
      readingId, userId: a.id, requestType, idempotencyKey, attempt: 1, promptVersion: "p1", model: "fake", latencyMs: 5, status: "SUCCEEDED" as const,
    });
    await db.aiRequest.createMany({
      data: [
        row(r.id, `interpret:${r.id}:1`, "initial_interpretation"),
        row(r.id, "fu-key-0001", "follow_up"),
        row(other.id, `interpret:${other.id}:1`, "initial_interpretation"),
      ],
    });
    const ids = (await db.aiRequest.findMany({ where: { readingId: r.id }, select: { id: true } })).map((x) => x.id);
    expect(ids).toHaveLength(2);

    expect((await remove(r.id, a.sid)).status).toBe(204);

    const detached = await db.aiRequest.findMany({ where: { id: { in: ids } } });
    expect(detached).toHaveLength(2);
    for (const d of detached) expect({ readingId: d.readingId, idempotencyKey: d.idempotencyKey }).toEqual({ readingId: null, idempotencyKey: null });
    expect(await db.aiRequest.count({ where: { idempotencyKey: { contains: r.id } } })).toBe(0);
    // Reading còn lại không bị đụng.
    expect(await db.aiRequest.findFirstOrThrow({ where: { readingId: other.id } })).toMatchObject({ idempotencyKey: `interpret:${other.id}:1` });
  });
});
