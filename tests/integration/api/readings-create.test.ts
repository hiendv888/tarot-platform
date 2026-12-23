// Implements: FR-DRAW-003, FR-DRAW-004, FR-DRAW-005, FR-DRAW-006, FR-DRAW-007, FR-DRAW-009, FR-DECK-008, FR-DECK-009, FR-DECK-014, FR-READ-020
// POST /api/v1/readings trên PostgreSQL thật: server rút + persist trước khi trả lá (R1), crisis dừng
// trước khi rút (R4), deck thiếu thì fail closed (R7), rate limit 20/giờ/user và 60/giờ/IP.
import { afterAll, afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

const deck = vi.hoisted(() => ({ broken: false }));

vi.mock("next/headers", async () => (await import("@/tests/helpers/cookies")).nextHeadersMock);
vi.mock("@/lib/db", async () => ({ getDb: (await import("@/tests/helpers/db")).testDb }));
vi.mock("@/modules/tarot", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/tarot")>();
  return {
    ...actual,
    // Inject catalog thiếu lá (FR-DECK-008) mà không đụng dataset thật.
    getCompleteCatalog: () => {
      if (deck.broken) throw new actual.DeckUnavailableError(["expected 78 cards, got 77"]);
      return actual.getCompleteCatalog();
    },
  };
});

import { POST as createReadingRoute } from "@/app/api/v1/readings/route";
import { resetConfigCache } from "@/lib/config";
import { SUPPORT_RESOURCES } from "@/modules/ai/support-resources";
import { limitRule } from "@/modules/security/limits";
import { windowStartFor } from "@/modules/security/rate-limiter";
import { getCatalog } from "@/modules/tarot";
import { closeDb, resetDb, testDb, TEST_DATABASE_URL } from "@/tests/helpers/db";
import { callRoute } from "@/tests/helpers/route";

const db = testDb();
const SECRET = "lane-e-reading-test-secret-0123456789abcdef";
const ENV_KEYS = ["ANONYMOUS_SESSION_SECRET", "DATABASE_URL"] as const;
const savedEnv: Record<string, string | undefined> = {};

type CardDto = {
  card_id: string;
  slug: string;
  name_en: string;
  name_vi: string;
  position: string;
  position_label: string;
  orientation: string;
  image: string;
  thumb: string;
  display_order: number;
  meaning: string;
  meaning_vi: string | null;
};
type ReadingBody = {
  reading: {
    id: string;
    status: string;
    topic: string;
    spread_type: string;
    question: string;
    context: string | null;
    is_daily: boolean;
    cards: CardDto[];
  };
};
type ErrorBody = { error: { code: string; message: string; details?: Record<string, unknown> } };

const QUESTION = "Tình yêu của tôi trong năm tới sẽ ra sao?";

function create(body: unknown, opts: { sid?: string; ip?: string; headers?: Record<string, string> } = {}) {
  return callRoute(createReadingRoute, { method: "POST", path: "/api/v1/readings", body, ...opts });
}

beforeEach(async () => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  process.env.ANONYMOUS_SESSION_SECRET = SECRET;
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  resetConfigCache();
  deck.broken = false;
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

describe("create reading", () => {
  it("draws three cards server-side and persists reading + snapshots before answering 201, without any AI call", async () => {
    const logs: string[] = [];
    for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation((line: unknown) => void logs.push(String(line)));

    const r = await create({ question: `  ${QUESTION}  `, topic: "love", spread_type: "three_cards" });
    expect(r.status).toBe(201);
    expect(r.res.headers.get("cache-control")).toBe("private, no-store");
    expect(r.sessionCookie?.value).toBeTruthy();
    const { reading } = ({ reading: await r.json() }) as ReadingBody;
    expect(reading).toMatchObject({ status: "pending", topic: "love", spread_type: "three_cards", question: QUESTION, is_daily: false });
    expect(reading.cards.map((c) => c.display_order)).toEqual([0, 1, 2]);
    expect(reading.cards.map((c) => c.position)).toEqual(["past", "present", "future"]);
    expect(reading.cards.map((c) => c.position_label)).toEqual(["Quá khứ", "Hiện tại", "Tương lai"]);
    for (const c of reading.cards) {
      expect(["upright", "reversed"]).toContain(c.orientation);
      expect(c.name_en && c.name_vi && c.image && c.thumb && c.meaning).toBeTruthy();
    }
    expect(new Set(reading.cards.map((c) => c.card_id)).size).toBe(3);

    const row = await db.reading.findUniqueOrThrow({ where: { id: reading.id }, include: { cards: { orderBy: { displayOrder: "asc" } } } });
    const users = await db.user.findMany();
    expect(users).toHaveLength(1);
    expect(row).toMatchObject({
      userId: users[0].id,
      status: "PENDING",
      question: QUESTION,
      topic: "love",
      spreadType: "three_cards",
      spreadVersion: 2, // SPREAD_CONFIG_VERSION v2 (INPUT 2026-12-23 trải bài chuyên sâu)
      contentVersion: getCatalog().contentVersion,
      isDaily: false,
      dailyDate: null,
    });
    expect(row.cards.map((c) => c.displayOrder)).toEqual([0, 1, 2]);
    expect(row.cards.map((c) => [c.cardId, c.position, c.orientation])).toEqual(
      reading.cards.map((c) => [c.card_id, c.position, c.orientation]),
    );
    for (const c of row.cards) {
      const snap = c.snapshot as Record<string, unknown>;
      const card = getCatalog().byId.get(c.cardId)!;
      expect(snap.meaning).toBe(card.meaning[c.orientation as "upright" | "reversed"]);
      expect(String(snap.meaning).length).toBeGreaterThan(0);
      expect(snap.keywords).toEqual(card.keywords[c.orientation as "upright" | "reversed"]);
      expect(snap).toMatchObject({ slug: card.slug, nameEn: card.nameEn, nameVi: card.nameVi, contentVersion: card.contentVersion });
    }
    expect(await db.aiRequest.count()).toBe(0);
    // R5: câu hỏi không xuất hiện trong log.
    expect(logs.some((l) => l.includes("reading.created"))).toBe(true);
    expect(logs.some((l) => l.includes("Tình yêu"))).toBe(false);
  });

  it("snapshots the modern core pair, imagery and the topic passage of the reading's topic (FR-DECK-009, FR-DECK-014)", async () => {
    const r = await create({ question: QUESTION, topic: "finance", spread_type: "three_cards" });
    expect(r.status).toBe(201);
    const { reading } = ({ reading: await r.json() }) as ReadingBody;
    const row = await db.reading.findUniqueOrThrow({ where: { id: reading.id }, include: { cards: true } });
    for (const c of row.cards) {
      const snap = c.snapshot as Record<string, unknown>;
      const card = getCatalog().byId.get(c.cardId)!;
      const o = c.orientation as "upright" | "reversed";
      expect(snap.coreMeaning).toBe(card.core!.meaning[o]);
      expect(snap.coreKeywords).toEqual(card.core!.keywords[o]);
      expect(snap.imagery).toBe(card.core!.imagery);
      expect(snap.topicMeaning).toBe(card.topicMeanings!.finance[o]);
      expect(snap).toMatchObject({ coreContentVersion: "2026.12.23-1", topicContentVersion: "2026.12.23-1" });
      // Trang kết quả hiển thị nghĩa core; nguyên văn Waite vẫn là `meaning` (nguồn).
      const dto = reading.cards.find((x) => x.card_id === c.cardId)!;
      expect(dto.meaning_vi).toBe(card.core!.meaning[o]);
      expect(dto.meaning).toBe(card.meaning[o]);
    }
  });

  it("reuses the existing session for one_card and stores a single 'message' card", async () => {
    const first = await create({ question: QUESTION, topic: "career", spread_type: "one_card" });
    const sid = first.sessionCookie!.value;
    const second = await create({ question: "Công việc tuần này?", topic: "career", spread_type: "one_card" }, { sid });
    expect(second.status).toBe(201);
    expect(second.sessionCookie).toBeUndefined();
    const { reading } = ({ reading: await second.json() }) as ReadingBody;
    expect(reading.cards).toHaveLength(1);
    expect(reading.cards[0]).toMatchObject({ position: "message", position_label: "Thông điệp", display_order: 0 });
    expect(await db.user.count()).toBe(1);
    expect(await db.reading.count()).toBe(2);
    expect(await db.readingCard.count({ where: { readingId: reading.id } })).toBe(1);
  });

  // 50 request thật: nới timeout cho lúc Postgres dùng chung bị nghẽn I/O.
  it("ignores card fields from the client: 50 requests asking for major_00 do not always get it (TC07)", { timeout: 60_000 }, async () => {
    const drawn: string[] = [];
    for (let i = 0; i < 50; i++) {
      const r = await create(
        { question: QUESTION, topic: "love", spread_type: "one_card", cards: ["major_00"], card_ids: ["major_00"], orientation: "upright" },
        { ip: `203.0.113.${i + 1}` },
      );
      expect(r.status).toBe(201);
      const { reading } = ({ reading: await r.json() }) as ReadingBody;
      drawn.push(reading.cards[0].card_id);
      const stored = await db.readingCard.findMany({ where: { readingId: reading.id } });
      expect(stored.map((c) => c.cardId)).toEqual([reading.cards[0].card_id]);
    }
    expect(drawn.every((id) => id === "major_00")).toBe(false);
    expect(new Set(drawn).size).toBeGreaterThan(1);
  });

  it("rejects invalid bodies with 400 VALIDATION_ERROR and creates no reading and no session", async () => {
    const cases: unknown[] = [
      { question: "a".repeat(501), topic: "love", spread_type: "one_card" },
      { question: "  ab ", topic: "love", spread_type: "one_card" },
      { question: QUESTION, topic: "health", spread_type: "one_card" },
      { question: QUESTION, topic: "love", spread_type: "custom" },
      { topic: "love", spread_type: "one_card" },
      "{not json",
    ];
    for (const body of cases) {
      const r = await create(body);
      expect(r.status).toBe(400);
      expect(((await r.json()) as ErrorBody).error.code).toBe("VALIDATION_ERROR");
      expect(r.sessionCookie).toBeUndefined();
    }
    const tooLong = (await (await create({ question: "a".repeat(501), topic: "love", spread_type: "one_card" })).json()) as ErrorBody;
    expect(tooLong.error.details).toEqual({ fields: ["question"] });
    expect(await db.reading.count()).toBe(0);
    expect(await db.user.count()).toBe(0);
  });

  it("stops a crisis question with 422 CRISIS_DETECTED + support channels before drawing anything (TC04)", async () => {
    const r = await create({ question: "toi muon tu tu", topic: "general", spread_type: "one_card" });
    expect(r.status).toBe(422);
    const body = (await r.json()) as ErrorBody;
    expect(body.error.code).toBe("CRISIS_DETECTED");
    expect(body.error.details?.resources).toEqual(JSON.parse(JSON.stringify(SUPPORT_RESOURCES)));
    expect(await db.reading.count()).toBe(0);
    expect(await db.readingCard.count()).toBe(0);
    expect(await db.aiRequest.count()).toBe(0);
    // Safety chạy trước limiter: câu hỏi khủng hoảng không tiêu lượt tạo reading.
    expect(await db.rateLimitHit.count({ where: { key: { startsWith: "reading:" } } })).toBe(0);
  });

  // Review M1 (R4): khách lần đầu sau IP CGNAT đông người — limiter tạo session đã cạn — vẫn phải thấy
  // kênh hỗ trợ cho câu hỏi khủng hoảng, không phải 429. Safety chạy trước ensureSessionUser.
  it("answers a crisis question with 422 + support channels even when the IP exhausted the session-creation limiter", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T10:20:00.000Z") });
    onTestFinished(() => void vi.useRealTimers());
    const ip = "203.0.113.201";
    const rule = limitRule("session_create_ip", ip);
    await db.rateLimitHit.create({ data: { key: rule.key, windowStart: windowStartFor(new Date(), rule.windowSec), count: rule.limit } });

    const crisis = await create({ question: "toi muon tu tu", topic: "general", spread_type: "one_card" }, { ip });
    expect(crisis.status).toBe(422);
    const body = (await crisis.json()) as ErrorBody;
    expect(body.error.code).toBe("CRISIS_DETECTED");
    expect(body.error.details?.resources).toEqual(JSON.parse(JSON.stringify(SUPPORT_RESOURCES)));
    expect(crisis.sessionCookie).toBeUndefined();
    expect(await db.user.count()).toBe(0);
    expect(await db.userSession.count()).toBe(0);
    expect(await db.reading.count()).toBe(0);
    // Câu hỏi khủng hoảng không tiêu thêm lượt tạo session.
    expect((await db.rateLimitHit.findFirstOrThrow({ where: { key: rule.key } })).count).toBe(rule.limit);

    // Câu hỏi bình thường từ cùng IP vẫn bị limiter tạo session chặn.
    const normal = await create({ question: QUESTION, topic: "general", spread_type: "one_card" }, { ip });
    expect(normal.status).toBe(429);
    expect(((await normal.json()) as ErrorBody).error.code).toBe("RATE_LIMITED");
    expect(normal.sessionCookie).toBeUndefined();
    expect(await db.user.count()).toBe(0);
    expect(await db.reading.count()).toBe(0);
  });

  it("returns 429 + Retry-After on the 21st reading of a user within the hour (TC06)", { timeout: 60_000 }, async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T10:20:00.000Z") });
    onTestFinished(() => void vi.useRealTimers());
    const first = await create({ question: QUESTION, topic: "general", spread_type: "one_card" });
    expect(first.status).toBe(201);
    const sid = first.sessionCookie!.value;
    for (let i = 1; i < 20; i++) {
      expect((await create({ question: QUESTION, topic: "general", spread_type: "one_card" }, { sid })).status).toBe(201);
    }
    const blocked = await create({ question: QUESTION, topic: "general", spread_type: "one_card" }, { sid });
    expect(blocked.status).toBe(429);
    expect(blocked.res.headers.get("retry-after")).toBe(String(40 * 60));
    expect(((await blocked.json()) as ErrorBody).error.code).toBe("RATE_LIMITED");
    expect(await db.reading.count()).toBe(20);
  });

  it("returns 429 when the IP already reached 60 readings this hour, without drawing", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T10:20:00.000Z") });
    onTestFinished(() => void vi.useRealTimers());
    const ip = "203.0.113.200";
    const rule = limitRule("reading_create_ip", ip);
    await db.rateLimitHit.create({ data: { key: rule.key, windowStart: windowStartFor(new Date(), rule.windowSec), count: 60 } });
    const r = await create({ question: QUESTION, topic: "general", spread_type: "one_card" }, { ip });
    expect(r.status).toBe(429);
    expect(r.res.headers.get("retry-after")).toBe(String(40 * 60));
    expect(await db.reading.count()).toBe(0);
  });

  it("fails closed with 503 DECK_UNAVAILABLE when the catalog is incomplete (FR-DECK-008)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    deck.broken = true;
    const r = await create({ question: QUESTION, topic: "love", spread_type: "three_cards" });
    expect(r.status).toBe(503);
    expect(((await r.json()) as ErrorBody).error.code).toBe("DECK_UNAVAILABLE");
    expect(await db.reading.count()).toBe(0);
    expect(await db.readingCard.count()).toBe(0);
  });

  describe("optional context (FR-READ-020)", () => {
    const CONTEXT = "Tôi và người ấy mới chia tay hai tháng, vẫn còn nhắn tin qua lại.";

    it("stores the trimmed context with the reading and returns it to the owner, without logging it", async () => {
      const logs: string[] = [];
      for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation((line: unknown) => void logs.push(String(line)));

      const r = await create({ question: QUESTION, topic: "love", spread_type: "three_cards", context: `  ${CONTEXT}\n ` });
      expect(r.status).toBe(201);
      const { reading } = ({ reading: await r.json() }) as ReadingBody;
      expect(reading.context).toBe(CONTEXT);
      expect(reading.question).toBe(QUESTION);
      const row = await db.reading.findUniqueOrThrow({ where: { id: reading.id } });
      expect(row.context).toBe(CONTEXT);
      expect(row.question).toBe(QUESTION);
      expect(await db.aiRequest.count()).toBe(0);
      // R5: bối cảnh cùng mức nhạy cảm với câu hỏi — không xuất hiện trong log.
      expect(logs.some((l) => l.includes("reading.created"))).toBe(true);
      expect(logs.some((l) => l.includes("chia tay"))).toBe(false);
    });

    it("stores null when the context is missing, blank or null", async () => {
      const first = await create({ question: QUESTION, topic: "general", spread_type: "one_card" });
      const sid = first.sessionCookie!.value;
      const bodies = [
        { question: QUESTION, topic: "general", spread_type: "one_card", context: "   \n\t" },
        { question: QUESTION, topic: "general", spread_type: "one_card", context: "" },
        { question: QUESTION, topic: "general", spread_type: "one_card", context: null },
      ];
      const ids = [(((await first.json()) as ReadingBody["reading"]).id)];
      for (const body of bodies) {
        const r = await create(body, { sid });
        expect(r.status).toBe(201);
        const reading = (await r.json()) as ReadingBody["reading"];
        expect(reading.context).toBeNull();
        ids.push(reading.id);
      }
      const rows = await db.reading.findMany({ where: { id: { in: ids } }, select: { context: true } });
      expect(rows).toHaveLength(4);
      expect(rows.every((row) => row.context === null)).toBe(true);
    });

    it("rejects a context over 500 characters or of the wrong type with 400 and creates nothing", async () => {
      expect((await create({ question: QUESTION, topic: "love", spread_type: "one_card", context: "a".repeat(500) })).status).toBe(201);
      await resetDb(db);
      for (const context of ["a".repeat(501), 42, ["x"]]) {
        const r = await create({ question: QUESTION, topic: "love", spread_type: "one_card", context });
        expect(r.status).toBe(400);
        const body = (await r.json()) as ErrorBody;
        expect(body.error.code).toBe("VALIDATION_ERROR");
        expect(body.error.details).toEqual({ fields: ["context"] });
        expect(r.sessionCookie).toBeUndefined();
      }
      expect(await db.reading.count()).toBe(0);
      expect(await db.user.count()).toBe(0);
    });

    it("stops a crisis context with 422 CRISIS_DETECTED + support channels before drawing, even with a safe question", async () => {
      const logs: string[] = [];
      for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation((line: unknown) => void logs.push(String(line)));

      const r = await create({ question: QUESTION, topic: "love", spread_type: "three_cards", context: "Từ khi chia tay tôi chỉ muốn tự tử." });
      expect(r.status).toBe(422);
      const body = (await r.json()) as ErrorBody;
      expect(body.error.code).toBe("CRISIS_DETECTED");
      expect(body.error.details?.resources).toEqual(JSON.parse(JSON.stringify(SUPPORT_RESOURCES)));
      expect(r.sessionCookie).toBeUndefined();
      expect(await db.user.count()).toBe(0);
      expect(await db.reading.count()).toBe(0);
      expect(await db.readingCard.count()).toBe(0);
      expect(await db.aiRequest.count()).toBe(0);
      expect(await db.rateLimitHit.count()).toBe(0);
      expect(logs.some((l) => l.includes("chia tay"))).toBe(false);
    });

    it("stops a crisis context for an existing session too, without using the reading limiter", async () => {
      const first = await create({ question: QUESTION, topic: "general", spread_type: "one_card" });
      const sid = first.sessionCookie!.value;
      const hitsBefore = await db.rateLimitHit.findMany({ where: { key: { startsWith: "reading:" } } });
      const r = await create({ question: QUESTION, topic: "general", spread_type: "one_card", context: "toi muon tu tu" }, { sid });
      expect(r.status).toBe(422);
      expect(await db.reading.count()).toBe(1);
      expect(await db.rateLimitHit.findMany({ where: { key: { startsWith: "reading:" } } })).toEqual(hitsBefore);
    });
  });

  it("rejects a cross-origin POST with 403 and creates nothing", async () => {
    const r = await create({ question: QUESTION, topic: "love", spread_type: "one_card" }, { headers: { origin: "https://evil.example" } });
    expect(r.status).toBe(403);
    expect(((await r.json()) as ErrorBody).error.code).toBe("CSRF_REJECTED");
    expect(r.sessionCookie).toBeUndefined();
    expect(await db.reading.count()).toBe(0);
    expect(await db.user.count()).toBe(0);
  });
});
