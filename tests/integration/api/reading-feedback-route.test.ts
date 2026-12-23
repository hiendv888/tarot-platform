// Implements: FR-ANA-003, FR-HIST-002, FR-HIST-006, FR-SEC-005, FR-SEC-001
// POST /api/v1/readings/{id}/feedback qua route handler thật + PostgreSQL thật: owner 404, 409 khi chưa COMPLETED,
// upsert một dòng mỗi reading kèm prompt_version + model của reading (không nội dung), GET chi tiết trả `feedback`,
// xoá reading / xoá toàn bộ dữ liệu xoá luôn đánh giá, rate limit `feedback_user`. Không gọi LLM.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", async () => (await import("@/tests/helpers/cookies")).nextHeadersMock);
vi.mock("@/lib/db", async () => ({ getDb: (await import("@/tests/helpers/db")).testDb }));

import type { ReadingStatus } from "@/generated/prisma/client";
import { POST as feedbackRoute } from "@/app/api/v1/readings/[id]/feedback/route";
import { DELETE as deleteReadingRoute, GET as getReadingRoute } from "@/app/api/v1/readings/[id]/route";
import { POST as postSession } from "@/app/api/v1/session/route";
import { DELETE as deleteMe } from "@/app/api/v1/users/me/route";
import { resetConfigCache } from "@/lib/config";
import { LIMITS } from "@/modules/security/limits";
import { closeDb, resetDb, testDb, TEST_DATABASE_URL } from "@/tests/helpers/db";
import { seedReading } from "@/tests/helpers/reading-fixtures";
import { callRoute } from "@/tests/helpers/route";

const db = testDb();
const SECRET = "feedback-route-test-session-secret-0123456789";
const ENV_KEYS = ["ANONYMOUS_SESSION_SECRET", "DATABASE_URL"] as const;
const savedEnv: Record<string, string | undefined> = {};
const PROMPT_VERSION = "interpretation-v2";
const MODEL = "m-read";
const INTERPRETATION = { summary: "Tóm tắt riêng tư", overall_interpretation: "Luận giải riêng tư", advice: "Lời khuyên" };

type Session = { sid: string; id: string };
type ErrorBody = { error: { code: string } };

async function newSession(ip: string): Promise<Session> {
  const r = await callRoute(postSession, { method: "POST", path: "/api/v1/session", ip });
  const body = (await r.json()) as { user: { id: string } };
  return { sid: r.sessionCookie!.value, id: body.user.id };
}

/** Reading đã luận giải xong: status COMPLETED kèm prompt_version + model như đường COMPLETED của interpret ghi. */
async function completedReading(userId: string, opts: { promptVersion?: string; model?: string } = {}) {
  const reading = await seedReading(db, userId, { status: "COMPLETED", interpretation: INTERPRETATION });
  await db.reading.update({
    where: { id: reading.id },
    data: { promptVersion: opts.promptVersion ?? PROMPT_VERSION, model: opts.model ?? MODEL, completedAt: new Date() },
  });
  return reading;
}

const rate = (id: string, sid: string | undefined, body: unknown, headers?: Record<string, string>) =>
  callRoute(feedbackRoute, { method: "POST", path: `/api/v1/readings/${id}/feedback`, sid, params: { id }, body, headers });
const detail = (id: string, sid: string) => callRoute(getReadingRoute, { method: "GET", path: `/api/v1/readings/${id}`, sid, params: { id } });
const errorCode = async (r: { json: () => Promise<unknown> }) => ((await r.json()) as ErrorBody).error.code;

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
  await closeDb();
});

describe("POST /api/v1/readings/{id}/feedback (FR-ANA-003)", () => {
  it("200 { rating } with private no-store; stores rating + the reading's prompt_version/model and no content", async () => {
    const a = await newSession("198.51.100.150");
    const reading = await completedReading(a.id);

    const r = await rate(reading.id, a.sid, { rating: "up" });

    expect(r.status).toBe(200);
    expect(r.res.headers.get("cache-control")).toBe("private, no-store");
    expect(await r.json()).toEqual({ rating: "up" });
    const rows = await db.readingFeedback.findMany({ where: { readingId: reading.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ readingId: reading.id, userId: a.id, rating: 1, promptVersion: PROMPT_VERSION, model: MODEL });
    // Không có cột nội dung: dòng chỉ gồm id, khoá ngoại, điểm, phiên bản luận giải và thời điểm.
    expect(Object.keys(rows[0]).sort()).toEqual(["createdAt", "id", "model", "promptVersion", "rating", "readingId", "updatedAt", "userId"]);
    expect(JSON.stringify(rows[0])).not.toContain("riêng tư");
  });

  it("sending again updates the single row (upsert by reading); the same request twice gives one row and one result", async () => {
    const a = await newSession("198.51.100.151");
    const reading = await completedReading(a.id);

    expect((await rate(reading.id, a.sid, { rating: "up" })).status).toBe(200);
    const first = await db.readingFeedback.findUniqueOrThrow({ where: { readingId: reading.id } });
    const down = await rate(reading.id, a.sid, { rating: "down" });
    expect(down.status).toBe(200);
    expect(await down.json()).toEqual({ rating: "down" });
    const again = await rate(reading.id, a.sid, { rating: "down" });
    expect(await again.json()).toEqual({ rating: "down" });

    const rows = await db.readingFeedback.findMany({ where: { readingId: reading.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: first.id, rating: -1, createdAt: first.createdAt });
    expect(rows[0].updatedAt.getTime()).toBeGreaterThanOrEqual(first.updatedAt.getTime());
  });

  it("two concurrent submissions for the same reading both succeed and leave exactly one row", async () => {
    const a = await newSession("198.51.100.152");
    const reading = await completedReading(a.id);

    const [x, y] = await Promise.all([rate(reading.id, a.sid, { rating: "up" }), rate(reading.id, a.sid, { rating: "down" })]);

    expect([x.status, y.status]).toEqual([200, 200]);
    expect(await db.readingFeedback.count({ where: { readingId: reading.id } })).toBe(1);
  });

  it("404 for another user's reading, a missing id, a malformed id and no session; nothing written (R9)", async () => {
    const a = await newSession("198.51.100.153");
    const b = await newSession("198.51.100.154");
    const aReading = await completedReading(a.id);
    await rate(aReading.id, a.sid, { rating: "up" });

    const responses = [
      await rate(aReading.id, b.sid, { rating: "down" }),
      await rate("6f1d1a3e-8a51-4c43-9a9e-1f3c2f6a7b10", b.sid, { rating: "down" }),
      await rate("not-a-uuid", b.sid, { rating: "down" }),
      await rate(aReading.id, undefined, { rating: "down" }),
    ];
    const bodies = new Set<string>();
    for (const r of responses) {
      expect(r.status).toBe(404);
      expect(await errorCode(r)).toBe("NOT_FOUND");
      bodies.add(JSON.stringify(((await r.json()) as ErrorBody).error));
    }
    // 404 đồng nhất: "của người khác" và "không tồn tại" không phân biệt được.
    expect(bodies.size).toBe(1);
    // Không có session: route không tạo user/cookie.
    expect(responses[3].sessionCookie).toBeUndefined();
    expect(await db.user.count()).toBe(2);
    const rows = await db.readingFeedback.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ readingId: aReading.id, userId: a.id, rating: 1 });
  });

  it.each(["PENDING", "INTERPRETING", "FAILED", "BLOCKED_SAFETY"] as const)(
    "409 READING_NOT_COMPLETED for a %s reading; nothing written",
    async (status: ReadingStatus) => {
      const a = await newSession("198.51.100.155");
      const reading = await seedReading(db, a.id, { status });
      const r = await rate(reading.id, a.sid, { rating: "up" });
      expect(r.status).toBe(409);
      expect(await errorCode(r)).toBe("READING_NOT_COMPLETED");
      expect(await db.readingFeedback.count()).toBe(0);
    },
  );

  it("400 VALIDATION_ERROR for a missing or unknown rating; nothing written", async () => {
    const a = await newSession("198.51.100.156");
    const reading = await completedReading(a.id);
    for (const body of [{}, { rating: "meh" }, { rating: 1 }, { rating: "UP" }, { rating: null }, "not json"]) {
      const r = await rate(reading.id, a.sid, body);
      expect(r.status).toBe(400);
      expect(await errorCode(r)).toBe("VALIDATION_ERROR");
    }
    expect(await db.readingFeedback.count()).toBe(0);
  });

  it("ignores any user_id/prompt_version/model sent by the client (server copies them from the owned reading)", async () => {
    const a = await newSession("198.51.100.157");
    const b = await newSession("198.51.100.158");
    const reading = await completedReading(a.id);
    const r = await rate(reading.id, a.sid, { rating: "down", user_id: b.id, prompt_version: "forged", model: "forged" });
    expect(r.status).toBe(200);
    expect(await db.readingFeedback.findUniqueOrThrow({ where: { readingId: reading.id } })).toMatchObject({
      userId: a.id,
      promptVersion: PROMPT_VERSION,
      model: MODEL,
      rating: -1,
    });
  });

  it("rejects a cross-site POST with 403 before touching the database", async () => {
    const a = await newSession("198.51.100.159");
    const reading = await completedReading(a.id);
    const r = await rate(reading.id, a.sid, { rating: "up" }, { origin: "https://evil.example" });
    expect(r.status).toBe(403);
    expect(await db.readingFeedback.count()).toBe(0);
  });

  it(`429 RATE_LIMITED with Retry-After after ${LIMITS.feedback_user.limit} submissions per hour per user; the stored rating is unchanged`, async () => {
    const a = await newSession("198.51.100.160");
    const reading = await completedReading(a.id);
    const { limit } = LIMITS.feedback_user;
    for (let i = 0; i < limit; i++) {
      const r = await rate(reading.id, a.sid, { rating: i % 2 === 0 ? "up" : "down" });
      expect(r.status).toBe(200);
    }
    const last = (limit - 1) % 2 === 0 ? 1 : -1;

    const blocked = await rate(reading.id, a.sid, { rating: last === 1 ? "down" : "up" });

    expect(blocked.status).toBe(429);
    expect(await errorCode(blocked)).toBe("RATE_LIMITED");
    expect(Number(blocked.res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await db.readingFeedback.findUniqueOrThrow({ where: { readingId: reading.id } })).rating).toBe(last);
    // Bộ đếm theo user, không theo IP thô; user khác không bị ảnh hưởng.
    const b = await newSession("198.51.100.161");
    const bReading = await completedReading(b.id);
    expect((await rate(bReading.id, b.sid, { rating: "up" })).status).toBe(200);
  });

  it("never logs the rating payload or reading content", async () => {
    const a = await newSession("198.51.100.162");
    const reading = await completedReading(a.id);
    const lines: string[] = [];
    for (const m of ["log", "info", "warn", "error"] as const) {
      vi.spyOn(console, m).mockImplementation((l: unknown) => void lines.push(String(l)));
    }
    await rate(reading.id, a.sid, { rating: "up" });
    const all = lines.join("\n");
    expect(all).not.toContain("riêng tư");
    expect(all).not.toContain(reading.question);
  });
});

describe("GET /api/v1/readings/{id} returns the current feedback to the owner (FR-ANA-003)", () => {
  it("is null before rating and follows the latest choice afterwards", async () => {
    const a = await newSession("198.51.100.170");
    const reading = await completedReading(a.id);

    const before = (await (await detail(reading.id, a.sid)).json()) as { feedback: unknown };
    expect(before.feedback).toBeNull();

    await rate(reading.id, a.sid, { rating: "up" });
    expect(((await (await detail(reading.id, a.sid)).json()) as { feedback: unknown }).feedback).toBe("up");

    await rate(reading.id, a.sid, { rating: "down" });
    const after = (await (await detail(reading.id, a.sid)).json()) as Record<string, unknown>;
    expect(after.feedback).toBe("down");
    // Không lộ phiên bản luận giải/model của đánh giá ra client.
    expect(JSON.stringify(after)).not.toContain(MODEL);
  });

  it("another user still gets 404 for the detail of a rated reading", async () => {
    const a = await newSession("198.51.100.171");
    const b = await newSession("198.51.100.172");
    const reading = await completedReading(a.id);
    await rate(reading.id, a.sid, { rating: "up" });
    expect((await detail(reading.id, b.sid)).status).toBe(404);
  });
});

describe("deleting removes feedback (FR-ANA-003, FR-HIST-006, FR-SEC-005)", () => {
  it("DELETE /readings/{id} removes that reading's feedback and keeps other readings' feedback", async () => {
    const a = await newSession("198.51.100.180");
    const one = await completedReading(a.id);
    const two = await completedReading(a.id);
    await rate(one.id, a.sid, { rating: "up" });
    await rate(two.id, a.sid, { rating: "down" });

    const r = await callRoute(deleteReadingRoute, { method: "DELETE", path: `/api/v1/readings/${one.id}`, sid: a.sid, params: { id: one.id } });

    expect(r.status).toBe(204);
    expect(await db.readingFeedback.count({ where: { readingId: one.id } })).toBe(0);
    expect(await db.readingFeedback.count({ where: { readingId: two.id } })).toBe(1);
    // Đánh giá lại reading đã xoá ⇒ 404, không tạo dòng mồ côi.
    const again = await rate(one.id, a.sid, { rating: "up" });
    expect(again.status).toBe(404);
    expect(await db.readingFeedback.count()).toBe(1);
  });

  it("DELETE /users/me removes every feedback of the user and leaves other users' feedback", async () => {
    const a = await newSession("198.51.100.181");
    const b = await newSession("198.51.100.182");
    const aReading = await completedReading(a.id);
    const bReading = await completedReading(b.id);
    await rate(aReading.id, a.sid, { rating: "up" });
    await rate(bReading.id, b.sid, { rating: "down" });

    const r = await callRoute(deleteMe, { method: "DELETE", path: "/api/v1/users/me", sid: a.sid });

    expect(r.status).toBe(204);
    expect(await db.readingFeedback.count({ where: { userId: a.id } })).toBe(0);
    expect(await db.readingFeedback.findMany({ select: { readingId: true, rating: true } })).toEqual([{ readingId: bReading.id, rating: -1 }]);
  });
});
