// Implements: FR-USER-007, FR-SEC-005, FR-USER-002, FR-READ-020, FR-ANA-003
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", async () => (await import("@/tests/helpers/cookies")).nextHeadersMock);
vi.mock("@/lib/db", async () => ({ getDb: (await import("@/tests/helpers/db")).testDb }));

import { POST as postSession } from "@/app/api/v1/session/route";
import { PATCH as patchPreferences } from "@/app/api/v1/users/me/preferences/route";
import { DELETE as deleteMe, GET as getMe } from "@/app/api/v1/users/me/route";
import { resetConfigCache } from "@/lib/config";
import { updatePreferences } from "@/modules/user/user-service";
import { closeDb, resetDb, testDb, TEST_DATABASE_URL } from "@/tests/helpers/db";
import { callRoute } from "@/tests/helpers/route";

const db = testDb();
const SECRET = "route-test-session-secret-0123456789abcdef";
const ENV_KEYS = ["ANONYMOUS_SESSION_SECRET", "DATABASE_URL"] as const;
const savedEnv: Record<string, string | undefined> = {};
const CARD_IDS = ["lane_a_t011_a", "lane_a_t011_b", "lane_a_t011_c"];

type MeBody = { user: { id: string; created_at: string; preferences: Record<string, unknown> } | null };

async function newSession(ip = "198.51.100.30") {
  const r = await callRoute(postSession, { method: "POST", path: "/api/v1/session", ip });
  return { sid: r.sessionCookie!.value, id: ((await r.json()) as MeBody).user!.id };
}
const me = async (sid?: string) => (await (await callRoute(getMe, { method: "GET", path: "/api/v1/users/me", sid })).json()) as MeBody;
const patch = (sid: string | undefined, body: unknown) =>
  callRoute(patchPreferences, { method: "PATCH", path: "/api/v1/users/me/preferences", sid, body });
const deleteMyData = (sid?: string, body?: unknown) => callRoute(deleteMe, { method: "DELETE", path: "/api/v1/users/me", sid, body });

/** Reading đầy đủ: bối cảnh, 1 lá, 2 message, 1 ai_request, 1 đánh giá — đủ để kiểm cascade và SET NULL. */
async function seedReading(userId: string, cardId: string) {
  const reading = await db.reading.create({
    data: {
      userId,
      question: "Câu hỏi riêng tư?",
      context: "Bối cảnh riêng tư của tôi.",
      topic: "love",
      spreadType: "one_card",
      spreadVersion: 1,
      contentVersion: "test",
      status: "COMPLETED",
    },
  });
  await db.readingCard.create({
    data: { readingId: reading.id, cardId, position: "single", orientation: "upright", displayOrder: 0, snapshot: {} },
  });
  await db.conversationMessage.createMany({
    data: [
      { userId, readingId: reading.id, role: "user", content: "hỏi tiếp?", idempotencyKey: `k-${reading.id}` },
      { userId, readingId: reading.id, role: "assistant", content: "trả lời", idempotencyKey: `k-${reading.id}` },
    ],
  });
  await db.aiRequest.create({
    data: { readingId: reading.id, userId, requestType: "initial_interpretation", attempt: 1, promptVersion: "p1", model: "fake", latencyMs: 5, status: "SUCCEEDED" },
  });
  await db.readingFeedback.create({ data: { readingId: reading.id, userId, rating: 1, promptVersion: "p1", model: "fake" } });
  return reading;
}

beforeAll(async () => {
  for (const id of CARD_IDS) {
    await db.tarotCard.upsert({
      where: { id },
      update: {},
      create: {
        id, slug: `test-${id}`, nameEn: id, nameVi: id, arcana: "major", number: 0, imageUrl: "/x.webp", thumbUrl: "/t.webp",
        keywords: {}, meanings: {}, description: "", sourceReference: {}, contentVersion: "test",
      },
    });
  }
});
beforeEach(async () => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  process.env.ANONYMOUS_SESSION_SECRET = SECRET;
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  resetConfigCache();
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
  await db.tarotCard.deleteMany({ where: { id: { in: CARD_IDS } } });
  await closeDb();
});

describe("preferences", () => {
  it("PATCH stores allowed keys and GET /users/me returns them", async () => {
    const a = await newSession();
    const r = await patch(a.sid, { reduceMotion: true });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ preferences: { reduceMotion: true } });
    expect((await me(a.sid)).user?.preferences).toEqual({ reduceMotion: true });
  });

  it("merges successive patches into the JSONB instead of replacing it", async () => {
    const a = await newSession();
    await patch(a.sid, { reduceMotion: true });
    await patch(a.sid, { defaultSpread: "three_cards" });
    await patch(a.sid, { reduceMotion: false });
    expect((await me(a.sid)).user?.preferences).toEqual({ reduceMotion: false, defaultSpread: "three_cards" });
    expect((await patch(a.sid, {})).status).toBe(200);
    expect((await me(a.sid)).user?.preferences).toEqual({ reduceMotion: false, defaultSpread: "three_cards" });
  });

  it("rejects unknown keys and wrong types with 400 VALIDATION_ERROR and changes nothing", async () => {
    const a = await newSession();
    await patch(a.sid, { reduceMotion: true });
    for (const body of [{ isAdmin: true }, { reduceMotion: true, isAdmin: true }, { reduceMotion: "yes" }, { defaultSpread: "five_cards" }, [1], "x"]) {
      const r = await patch(a.sid, body);
      expect(r.status).toBe(400);
      expect(((await r.json()) as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
    }
    expect((await me(a.sid)).user?.preferences).toEqual({ reduceMotion: true });
  });

  it("cannot target another user: user_id in the body is an unknown key (400) and B stays untouched", async () => {
    const b = await newSession("198.51.100.31");
    const a = await newSession("198.51.100.32");
    expect((await patch(a.sid, { user_id: b.id, reduceMotion: true })).status).toBe(400);
    await patch(a.sid, { defaultSpread: "one_card" });
    expect((await me(b.sid)).user?.preferences).toEqual({});
    expect((await me(a.sid)).user?.preferences).toEqual({ defaultSpread: "one_card" });
  });

  it("requires a session: 401 without cookie and no user is created", async () => {
    const r = await patch(undefined, { reduceMotion: true });
    expect(r.status).toBe(401);
    expect(r.sessionCookie).toBeUndefined();
    expect(await db.user.count()).toBe(0);
  });

  it("merges atomically under concurrent patches (no lost update)", async () => {
    const a = await newSession();
    await Promise.all([
      updatePreferences(db, a.id, { reduceMotion: true }),
      updatePreferences(db, a.id, { defaultSpread: "three_cards" }),
    ]);
    expect((await me(a.sid)).user?.preferences).toEqual({ reduceMotion: true, defaultSpread: "three_cards" });
  });
});

describe("delete my data", () => {
  // Review m5 (R5): idempotency_key (mang id reading hoặc chuỗi client đặt) không sống sót sau xoá dữ liệu.
  it("clears idempotency_key on every detached ai_request of the user, leaving other users' keys intact", async () => {
    const a = await newSession("198.51.100.42");
    const aReading = await seedReading(a.id, CARD_IDS[0]);
    const b = await newSession("198.51.100.43");
    const bReading = await seedReading(b.id, CARD_IDS[1]);
    await db.aiRequest.createMany({
      data: [
        { readingId: aReading.id, userId: a.id, requestType: "follow_up", idempotencyKey: `k-${aReading.id}`, attempt: 1, promptVersion: "p1", model: "fake", latencyMs: 5, status: "SUCCEEDED" },
        // Dòng của A đã mất liên kết reading từ trước (reading bị xoá trước khi có bản sửa) nhưng còn key.
        { readingId: null, userId: a.id, requestType: "initial_interpretation", idempotencyKey: "interpret:old-reading:1", attempt: 1, promptVersion: "p1", model: "fake", latencyMs: 5, status: "FAILED" },
        { readingId: bReading.id, userId: b.id, requestType: "follow_up", idempotencyKey: `k-${bReading.id}`, attempt: 1, promptVersion: "p1", model: "fake", latencyMs: 5, status: "SUCCEEDED" },
      ],
    });
    const aIds = (await db.aiRequest.findMany({ where: { userId: a.id }, select: { id: true } })).map((x) => x.id);
    expect(aIds).toHaveLength(3);

    vi.spyOn(console, "log").mockImplementation(() => {});
    expect((await deleteMyData(a.sid)).status).toBe(204);

    const detached = await db.aiRequest.findMany({ where: { id: { in: aIds } } });
    expect(detached).toHaveLength(3);
    for (const row of detached) {
      expect({ userId: row.userId, readingId: row.readingId, idempotencyKey: row.idempotencyKey }).toEqual({
        userId: null,
        readingId: null,
        idempotencyKey: null,
      });
    }
    expect(await db.aiRequest.count({ where: { idempotencyKey: { contains: aReading.id } } })).toBe(0);
    expect(await db.aiRequest.findFirstOrThrow({ where: { readingId: bReading.id, requestType: "follow_up" } })).toMatchObject({
      userId: b.id,
      idempotencyKey: `k-${bReading.id}`,
    });
  });

  it("hard-deletes every content row of the user, detaches ai_requests and kills all sessions", async () => {
    const a = await newSession("198.51.100.40");
    const otherDeviceOfA = await db.userSession.count({ where: { userId: a.id } });
    expect(otherDeviceOfA).toBe(1);
    for (const card of CARD_IDS) await seedReading(a.id, card);
    const b = await newSession("198.51.100.41");
    const bReading = await seedReading(b.id, CARD_IDS[0]);
    const aiBefore = await db.aiRequest.count();
    expect(aiBefore).toBe(4);

    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((l: unknown) => void lines.push(String(l)));
    const r = await deleteMyData(a.sid);
    expect(r.status).toBe(204);
    expect(r.sessionCookie?.value).toBe("");
    expect(r.sessionCookie?.attributes["max-age"]).toBe("0");

    // 0 dòng nội dung còn lại cho A.
    expect(await db.user.count({ where: { id: a.id } })).toBe(0);
    expect(await db.userSession.count({ where: { userId: a.id } })).toBe(0);
    expect(await db.reading.count({ where: { userId: a.id } })).toBe(0);
    expect(await db.conversationMessage.count({ where: { userId: a.id } })).toBe(0);
    expect(await db.readingCard.count({ where: { readingId: { not: bReading.id } } })).toBe(0);
    expect(await db.readingFeedback.count({ where: { userId: a.id } })).toBe(0);
    expect(await db.readingFeedback.count({ where: { readingId: { not: bReading.id } } })).toBe(0);

    // ai_requests còn (số liệu chi phí) nhưng không còn trỏ về A hay reading của A.
    expect(await db.aiRequest.count()).toBe(aiBefore);
    // (Lọc bằng `userId: null`: `reading_id <> X` trong SQL loại luôn dòng NULL.)
    const detached = await db.aiRequest.findMany({ where: { userId: null } });
    expect(detached).toHaveLength(3);
    for (const row of detached) {
      expect(row.userId).toBeNull();
      expect(row.readingId).toBeNull();
    }

    // Token cũ không còn resolve.
    expect(await me(a.sid)).toEqual({ user: null });

    // B không bị ảnh hưởng.
    expect(await db.reading.count({ where: { userId: b.id } })).toBe(1);
    expect(await db.conversationMessage.count({ where: { userId: b.id } })).toBe(2);
    expect(await db.aiRequest.count({ where: { userId: b.id, readingId: bReading.id } })).toBe(1);
    expect(await db.readingFeedback.count({ where: { userId: b.id, readingId: bReading.id } })).toBe(1);
    expect((await me(b.sid)).user?.id).toBe(b.id);

    // Log sự kiện chỉ có số đếm, không có nội dung hay id (R5, R12).
    const entry = lines.map((l) => JSON.parse(l)).find((e) => e.event === "user.data_deleted");
    expect(entry).toBeDefined();
    expect(entry.count).toBe(3);
    expect(entry.userId).toBeUndefined();
    expect(lines.join("\n")).not.toContain("Câu hỏi riêng tư");
    expect(lines.join("\n")).not.toContain("Bối cảnh riêng tư");
  });

  it("ignores a user_id in the body: only the session owner's data is deleted", async () => {
    const b = await newSession("198.51.100.42");
    await seedReading(b.id, CARD_IDS[1]);
    const a = await newSession("198.51.100.43");
    expect((await deleteMyData(a.sid, { user_id: b.id })).status).toBe(204);
    expect(await db.user.count({ where: { id: a.id } })).toBe(0);
    expect(await db.user.count({ where: { id: b.id } })).toBe(1);
    expect(await db.reading.count({ where: { userId: b.id } })).toBe(1);
  });

  it("is idempotent: repeating the request or calling without a session deletes nothing else", async () => {
    const a = await newSession("198.51.100.44");
    await seedReading(a.id, CARD_IDS[2]);
    const b = await newSession("198.51.100.45");
    expect((await deleteMyData(a.sid)).status).toBe(204);
    const again = await deleteMyData(a.sid);
    expect(again.status).toBe(204);
    expect(again.sessionCookie?.attributes["max-age"]).toBe("0");
    const anonymous = await deleteMyData();
    expect(anonymous.status).toBe(204);
    expect(await db.user.count()).toBe(1);
    expect((await me(b.sid)).user?.id).toBe(b.id);
  });
});
