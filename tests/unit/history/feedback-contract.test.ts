// Implements: FR-ANA-003 — phần thuần của đánh giá luận giải: schema body, ánh xạ rating ↔ DB (1/-1), `feedback` trong
// ReadingDto, ngưỡng `feedback_user`, và repository coi reading bị xoá giữa chừng (FK) là không tồn tại.
import { describe, expect, it } from "vitest";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { saveOwnedFeedback } from "@/modules/history/reading-repository";
import { feedbackBodySchema } from "@/modules/history/schemas";
import { FEEDBACK_RATING_VALUE, toFeedbackDto, toReadingDto, type ReadingRecord } from "@/modules/reading/dto";
import { LIMITS, limitRule } from "@/modules/security/limits";

const USER = "6f1c1d2e-0000-4000-8000-000000000001";
const READING = "6f1d1a3e-8a51-4c43-9a9e-1f3c2f6a7b10";

describe("feedback body schema", () => {
  it("accepts exactly up/down and strips unknown keys (user_id, prompt_version, model never come from the client)", () => {
    expect(feedbackBodySchema.parse({ rating: "up" })).toEqual({ rating: "up" });
    expect(feedbackBodySchema.parse({ rating: "down", user_id: USER, prompt_version: "x", model: "y" })).toEqual({ rating: "down" });
  });

  it.each([{}, { rating: "UP" }, { rating: 1 }, { rating: -1 }, { rating: null }, { rating: "" }])("rejects %j", (body) => {
    expect(feedbackBodySchema.safeParse(body).success).toBe(false);
  });
});

describe("feedback rating mapping", () => {
  it("stores up as 1 and down as -1 (CHECK rating IN (-1, 1))", () => {
    expect(FEEDBACK_RATING_VALUE).toEqual({ up: 1, down: -1 });
  });

  it("maps stored values back and anything else to null", () => {
    expect(toFeedbackDto(1)).toBe("up");
    expect(toFeedbackDto(-1)).toBe("down");
    for (const v of [0, 2, null, undefined]) expect(toFeedbackDto(v)).toBeNull();
  });

  it("puts the owner's current feedback on the reading dto, null when absent", () => {
    const record: ReadingRecord = {
      id: READING,
      status: "COMPLETED",
      topic: "love",
      spreadType: "one_card",
      question: "Câu hỏi?",
      context: null,
      isDaily: false,
      createdAt: new Date("2026-12-23T03:04:05.678Z"),
      interpretation: null,
      failureCount: 0,
      cards: [],
    };
    expect(toReadingDto(record).feedback).toBeNull();
    expect(toReadingDto({ ...record, feedback: null }).feedback).toBeNull();
    expect(toReadingDto({ ...record, feedback: { rating: 1 } }).feedback).toBe("up");
    expect(toReadingDto({ ...record, feedback: { rating: -1 } }).feedback).toBe("down");
  });
});

describe("feedback rate limit", () => {
  it("has its own per-user counter that never shares a row with reading/ai counters", () => {
    expect(LIMITS.feedback_user).toMatchObject({ by: "user", limit: 30, windowSec: 3600 });
    expect(limitRule("feedback_user", USER).key).toBe(`feedback:user:${USER}`);
  });
});

describe("saveOwnedFeedback", () => {
  const completed = { status: "COMPLETED", promptVersion: "interpretation-v2", model: "m-read" };

  function fakeDb(reading: unknown, upsert: () => Promise<unknown>) {
    const calls: unknown[] = [];
    const db = {
      reading: {
        findFirst: async (args: unknown) => {
          calls.push(args);
          return reading;
        },
      },
      readingFeedback: { upsert },
    } as unknown as PrismaClient;
    return { db, calls };
  }

  it("filters the reading by id AND the session user id", async () => {
    const { db, calls } = fakeDb(completed, async () => ({}));
    expect(await saveOwnedFeedback(db, READING, USER, 1)).toBe("saved");
    expect(calls[0]).toMatchObject({ where: { id: READING, userId: USER } });
  });

  it("treats a reading deleted between the ownership check and the upsert (FK violation) as not found", async () => {
    const fk = new Prisma.PrismaClientKnownRequestError("fk", { code: "P2003", clientVersion: "test" });
    const { db } = fakeDb(completed, async () => {
      throw fk;
    });
    expect(await saveOwnedFeedback(db, READING, USER, -1)).toBe("not_found");
  });

  it("rethrows any other database error", async () => {
    const other = new Prisma.PrismaClientKnownRequestError("boom", { code: "P2010", clientVersion: "test" });
    const { db } = fakeDb(completed, async () => {
      throw other;
    });
    await expect(saveOwnedFeedback(db, READING, USER, 1)).rejects.toBe(other);
  });

  it("fails closed when a COMPLETED reading lacks prompt_version/model instead of inventing them", async () => {
    const { db } = fakeDb({ ...completed, model: null }, async () => ({}));
    await expect(saveOwnedFeedback(db, READING, USER, 1)).rejects.toThrow();
  });

  it("never queries without a session user id or with a malformed reading id", async () => {
    const { db, calls } = fakeDb(completed, async () => ({}));
    await expect(saveOwnedFeedback(db, READING, "", 1)).rejects.toThrow(TypeError);
    expect(await saveOwnedFeedback(db, "../x", USER, 1)).toBe("not_found");
    expect(calls).toHaveLength(0);
  });
});
