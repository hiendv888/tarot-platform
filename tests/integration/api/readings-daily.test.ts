// Implements: FR-DRAW-008
// POST /api/v1/readings/daily: một lá mỗi user mỗi ngày giờ Việt Nam; gọi lại trả đúng reading cũ (R1 —
// không cho rút lại). Race giữa hai request do unique (user_id, daily_date) quyết, không check-then-insert.
import { afterAll, afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

vi.mock("next/headers", async () => (await import("@/tests/helpers/cookies")).nextHeadersMock);
vi.mock("@/lib/db", async () => ({ getDb: (await import("@/tests/helpers/db")).testDb }));

import { POST as dailyRoute } from "@/app/api/v1/readings/daily/route";
import { POST as postSession } from "@/app/api/v1/session/route";
import { resetConfigCache } from "@/lib/config";
import { createDailyReading, DAILY_QUESTION, vnDate } from "@/modules/reading/daily";
import { toDbDate } from "@/modules/reading/calendar";
import { buildSnapshot } from "@/modules/reading/snapshot";
import { getCatalog } from "@/modules/tarot";
import { closeDb, resetDb, testDb, TEST_DATABASE_URL } from "@/tests/helpers/db";
import { callRoute } from "@/tests/helpers/route";

const db = testDb();
const SECRET = "lane-e-daily-test-secret-0123456789abcdef";
const ENV_KEYS = ["ANONYMOUS_SESSION_SECRET", "DATABASE_URL"] as const;
const savedEnv: Record<string, string | undefined> = {};

type DailyBody = {
  reading: { id: string; status: string; topic: string; spread_type: string; question: string; is_daily: boolean; cards: { card_id: string; orientation: string; position: string }[] };
};

async function newSession(ip: string) {
  const r = await callRoute(postSession, { method: "POST", path: "/api/v1/session", ip });
  return { sid: r.sessionCookie!.value, id: ((await r.json()) as { user: { id: string } }).user.id };
}
const daily = (opts: { sid?: string; ip?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
  callRoute(dailyRoute, { method: "POST", path: "/api/v1/readings/daily", ...opts });

function freezeAt(iso: string) {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(iso) });
  onTestFinished(() => void vi.useRealTimers());
}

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
  vi.useRealTimers();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await resetDb(db);
  await closeDb();
});

describe("daily reading", () => {
  it("creates a one_card general reading with the fixed question and is_daily, then returns the same one (201 then 200)", async () => {
    freezeAt("2026-12-23T10:20:00.000Z");
    const first = await daily();
    expect(first.status).toBe(201);
    expect(first.res.headers.get("cache-control")).toBe("private, no-store");
    const sid = first.sessionCookie!.value;
    const a = ({ reading: await first.json() }) as DailyBody;
    expect(a.reading).toMatchObject({ status: "pending", topic: "general", spread_type: "one_card", question: DAILY_QUESTION, is_daily: true });
    expect(a.reading.cards).toHaveLength(1);
    expect(a.reading.cards[0].position).toBe("message");

    const second = await daily({ sid });
    expect(second.status).toBe(200);
    const b = ({ reading: await second.json() }) as DailyBody;
    expect(b.reading.id).toBe(a.reading.id);
    expect(b.reading.cards).toEqual(a.reading.cards);

    const rows = await db.reading.findMany({ include: { cards: true } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ isDaily: true, dailyDate: toDbDate("2026-12-23"), spreadType: "one_card", topic: "general" });
    expect(rows[0].cards).toHaveLength(1);
  });

  it("uses the Vietnamese calendar day: 23:30 UTC already counts as the next day", async () => {
    freezeAt("2026-12-23T16:30:00.000Z"); // 23:30 giờ VN ngày 23
    const first = await daily();
    const sid = first.sessionCookie!.value;
    const day1 = (({ reading: await first.json() }) as DailyBody).reading.id;

    vi.setSystemTime(new Date("2026-12-23T23:30:00.000Z")); // 06:30 giờ VN ngày 24, cùng ngày UTC
    const next = await daily({ sid });
    expect(next.status).toBe(201);
    const day2 = (({ reading: await next.json() }) as DailyBody).reading.id;
    expect(day2).not.toBe(day1);

    const dates = (await db.reading.findMany({ orderBy: { dailyDate: "asc" } })).map((r) => r.dailyDate?.toISOString().slice(0, 10));
    expect(dates).toEqual(["2026-12-23", "2026-12-24"]);
  });

  it("gives each user their own daily card", async () => {
    freezeAt("2026-12-23T10:20:00.000Z");
    const a = await newSession("198.51.100.80");
    const b = await newSession("198.51.100.81");
    const ra = ({ reading: await (await daily({ sid: a.sid })).json() }) as DailyBody;
    const rb = ({ reading: await (await daily({ sid: b.sid })).json() }) as DailyBody;
    expect(ra.reading.id).not.toBe(rb.reading.id);
    expect(await db.reading.count({ where: { userId: a.id } })).toBe(1);
    expect(await db.reading.count({ where: { userId: b.id } })).toBe(1);
  });

  it("two concurrent requests from the same user produce exactly one reading", async () => {
    freezeAt("2026-12-23T10:20:00.000Z");
    const a = await newSession("198.51.100.82");
    const results = await Promise.all([daily({ sid: a.sid }), daily({ sid: a.sid })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 201]);
    const ids = await Promise.all(results.map(async (r) => (({ reading: await r.json() }) as DailyBody).reading.id));
    expect(ids[0]).toBe(ids[1]);
    expect(await db.reading.count()).toBe(1);
    expect(await db.readingCard.count()).toBe(1);

    const burst = await Promise.all(Array.from({ length: 5 }, () => createDailyReading(db, { userId: a.id, ip: "198.51.100.82" })));
    expect(new Set(burst.map((r) => r.reading.id))).toEqual(new Set([ids[0]]));
    expect(burst.every((r) => !r.created)).toBe(true);
    expect(await db.reading.count()).toBe(1);
  });

  it("lets the unique constraint decide a lost race: the loser returns the winner's reading (P2002)", async () => {
    const a = await newSession("198.51.100.83");
    const now = new Date();
    const day = vnDate(now);
    const card = getCatalog().cards[5];
    const drawn = { cardId: card.id, position: "message", orientation: "upright" as const, displayOrder: 0 };

    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let markInserted!: (id: string) => void;
    const inserted = new Promise<string>((r) => (markInserted = r));
    // Request "thắng" giữ transaction chưa commit: request sau không thấy nó ở bước đọc, phải đụng unique.
    const winner = db.$transaction(
      async (tx) => {
        const r = await tx.reading.create({
          data: {
            userId: a.id, question: DAILY_QUESTION, topic: "general", spreadType: "one_card", spreadVersion: 1,
            contentVersion: getCatalog().contentVersion, isDaily: true, dailyDate: toDbDate(day),
            cards: { create: [{ ...drawn, snapshot: buildSnapshot(card, drawn, "one_card", "general") }] },
          },
        });
        markInserted(r.id);
        await gate;
        return r.id;
      },
      { timeout: 20_000 },
    );
    const winnerId = await inserted;

    const logs: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: unknown) => void logs.push(String(line)));
    const loser = createDailyReading(db, { userId: a.id, ip: "198.51.100.83", now });
    // Chờ tới khi INSERT của request thua thật sự bị chặn bởi khoá unique rồi mới commit request thắng.
    const deadline = Date.now() + 10_000;
    for (;;) {
      const [{ waiting }] = await db.$queryRaw<{ waiting: number }[]>`
        SELECT count(*)::int AS waiting FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`;
      if (waiting > 0) break;
      if (Date.now() > deadline) throw new Error("loser never blocked on the unique index");
      await new Promise((r) => setTimeout(r, 25));
    }
    release();
    const [result] = await Promise.all([loser, winner]);

    expect(result.created).toBe(false);
    expect(result.reading.id).toBe(winnerId);
    expect(result.reading.cards.map((c) => c.card_id)).toEqual([card.id]);
    expect(await db.reading.count()).toBe(1);
    expect(logs.some((l) => l.includes("reading.daily_conflict"))).toBe(true);
  });

  it("ignores any body fields and rejects a cross-origin POST with 403", async () => {
    freezeAt("2026-12-23T10:20:00.000Z");
    const r = await daily({ body: { cards: ["major_00"], question: "đổi câu hỏi", topic: "love", spread_type: "three_cards" } });
    expect(r.status).toBe(201);
    expect((({ reading: await r.json() }) as DailyBody).reading).toMatchObject({ question: DAILY_QUESTION, topic: "general", spread_type: "one_card" });

    const evil = await daily({ headers: { origin: "https://evil.example" } });
    expect(evil.status).toBe(403);
    expect(await db.reading.count()).toBe(1);
  });
});
