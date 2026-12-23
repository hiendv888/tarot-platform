// Implements: FR-READ-002, FR-READ-013, FR-READ-014, FR-READ-015, FR-READ-016, FR-READ-018, FR-READ-020, FR-READ-021, FR-ANA-001
// follow-up trên PostgreSQL thật với FakeProvider inject qua deps (không gọi LLM thật): context chỉ thuộc
// reading hiện tại, idempotency key (message user là khoá), ≤ 5 follow-up, lỗi cuối xoá message user.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/http/errors";
import { askFollowUp, type FollowUpDeps, type FollowUpResponse } from "@/modules/ai/follow-up-service";
import { interpretReading } from "@/modules/ai/interpretation-service";
import { ProviderError } from "@/modules/ai/provider";
import { FakeProvider, type FakeStep } from "@/modules/ai/providers/fake-provider";
import { FOLLOW_UP_PROMPT_VERSION } from "@/modules/ai/prompts/follow-up.prompt";
import { SUPPORT_RESOURCES } from "@/modules/ai/support-resources";
import { deleteReading } from "@/modules/history/history-service";
import { closeDb, resetDb, testDb } from "@/tests/helpers/db";
import {
  cardRows,
  loggedEntries,
  noSleep,
  seedAiRequests,
  seedReading,
  seedUser,
  testAiConfig,
  testModelFor,
  waitFor,
} from "@/tests/helpers/reading-fixtures";

const db = testDb();
const IP = "198.51.100.91";

const scripted = (steps: FakeStep[]) => FakeProvider.scripted(steps, { modelFor: testModelFor });
const auto = () => FakeProvider.auto({ modelFor: testModelFor });
const timeout = (): FakeStep => ({ error: new ProviderError("AI_TIMEOUT") });

function depsWith(fake: FakeProvider, overrides: Partial<FollowUpDeps> = {}): FollowUpDeps {
  return { db, provider: () => fake, ai: testAiConfig(), sleep: noSleep, random: () => 0, ...overrides };
}

async function appErrorOf(p: Promise<unknown>): Promise<AppError> {
  const err = await p.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  return err as AppError;
}

/** Reading đã COMPLETED qua đúng luồng interpret (2 message ban đầu, interpretation hợp lệ). */
async function completedReading(userId: string, question?: string, context?: string) {
  const reading = await seedReading(db, userId, { question, context });
  const res = await interpretReading(depsWith(auto()), { readingId: reading.id, userId, ip: IP });
  expect(res.status).toBe("completed");
  return db.reading.findUniqueOrThrow({ where: { id: reading.id } });
}

function answered(res: FollowUpResponse) {
  if (!("message" in res)) throw new Error(`expected an answer, got ${JSON.stringify(res)}`);
  return res;
}

const ask = (fake: FakeProvider, readingId: string, userId: string, question: string, idempotencyKey: string, extra: Partial<FollowUpDeps> = {}) =>
  askFollowUp(depsWith(fake, extra), { readingId, userId, ip: IP, question, idempotencyKey });

beforeEach(async () => {
  await resetDb(db);
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await resetDb(db);
  await closeDb();
});

describe("follow-up service", () => {
  it("TC10 follow-up -> 200 assistant message; +2 messages; reading count, status and cards unchanged; ai_requests follow_up with m-follow", async () => {
    const user = await seedUser(db);
    const reading = await completedReading(user.id);
    const cardsBefore = await cardRows(db, reading.id);
    const fake = auto();

    const res = answered(await ask(fake, reading.id, user.id, "Tôi nên làm gì trong tuần này?", "fu-key-0001"));

    expect(Object.keys(res).sort()).toEqual(["message", "reading_id", "usage"]);
    expect(res.reading_id).toBe(reading.id);
    expect(res.message.role).toBe("assistant");
    expect(res.message.content.length).toBeGreaterThan(0);
    expect(Number.isNaN(Date.parse(res.message.created_at))).toBe(false);
    expect(res.usage.input_tokens).toBeGreaterThan(0);
    expect(res.usage.output_tokens).toBeGreaterThan(0);
    expect(fake.calls).toBe(1);
    expect(fake.requests[0].method).toBe("followUp");

    const messages = await db.conversationMessage.findMany({ where: { readingId: reading.id }, orderBy: [{ createdAt: "asc" }, { role: "desc" }] });
    expect(messages).toHaveLength(4);
    expect(messages.slice(2).map((m) => [m.role, m.content, m.idempotencyKey])).toEqual([
      ["user", "Tôi nên làm gì trong tuần này?", "fu-key-0001"],
      ["assistant", res.message.content, "fu-key-0001"],
    ]);
    expect(messages[3].id).toBe(res.message.id);
    expect(await db.reading.count({ where: { userId: user.id } })).toBe(1);
    const after = await db.reading.findUniqueOrThrow({ where: { id: reading.id } });
    expect(after.status).toBe("COMPLETED");
    expect(after.interpretation).toEqual(reading.interpretation);
    expect(await cardRows(db, reading.id)).toBe(cardsBefore);

    const rows = await db.aiRequest.findMany({ where: { readingId: reading.id, requestType: "follow_up" } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: user.id,
      idempotencyKey: "fu-key-0001",
      attempt: 1,
      promptVersion: FOLLOW_UP_PROMPT_VERSION,
      model: "m-follow",
      status: "SUCCEEDED",
      errorCode: null,
    });
  });

  it("context contains only this reading: original question, cards without meanings, summary + overall, its messages, new question", async () => {
    const user = await seedUser(db);
    const a = await completedReading(user.id, "Câu hỏi gốc của reading A về gia đình?");
    const b = await completedReading(user.id, "Câu hỏi gốc của reading B về công việc?");
    await ask(auto(), a.id, user.id, "Tin hỏi tiếp chỉ có ở reading A", "fu-key-a-001");
    const fake = auto();

    await ask(fake, b.id, user.id, "Câu hỏi tiếp theo cho reading B?", "fu-key-b-001");

    const input = fake.lastRequest?.input ?? "";
    expect(input).toContain("Câu hỏi gốc của reading B về công việc?");
    expect(input).toContain("Câu hỏi tiếp theo cho reading B?");
    const interp = b.interpretation as { summary: string; overall_interpretation: string };
    expect(input).toContain(interp.summary);
    expect(input).toContain(interp.overall_interpretation);
    expect(input).not.toContain("reading A");
    expect(input).not.toContain("Tin hỏi tiếp chỉ có ở reading A");
    const bCards = await db.readingCard.findMany({ where: { readingId: b.id } });
    for (const c of bCards) {
      const snap = c.snapshot as { nameEn: string; meaning: string };
      expect(input).toContain(`name_en="${snap.nameEn}"`);
      expect(input).not.toContain(snap.meaning);
    }
    expect((input.match(/<card /g) ?? []).length).toBe(bCards.length);
    expect(fake.lastRequest?.instructions).not.toContain("Câu hỏi tiếp theo cho reading B?");
    expect(fake.lastRequest?.schemaName).toBe("tarot_follow_up");
  });

  it("FR-READ-020 the reading's context is sent as <original_context>; follow-up keeps its own output cap and timeout", async () => {
    const user = await seedUser(db);
    const reading = await completedReading(user.id, "Công việc tháng tới của tôi?", "Tôi đang thử việc, còn 2 tháng.");
    const fake = auto();
    const ai = testAiConfig({ maxOutputTokens: 900, timeoutMs: 12_345, readingMaxOutputTokens: 2600, readingTimeoutMs: 54_321 });

    await ask(fake, reading.id, user.id, "Tôi nên ưu tiên việc gì?", "fu-key-ctx-1", { ai });

    const input = fake.lastRequest?.input ?? "";
    expect(input).toContain("</original_question>\n<original_context>\nTôi đang thử việc, còn 2 tháng.\n</original_context>");
    expect(fake.lastRequest?.instructions).not.toContain("Tôi đang thử việc");
    expect(fake.lastRequest).toMatchObject({ maxOutputTokens: 900, timeoutMs: 12_345, schemaName: "tarot_follow_up" });
  });

  it("context carries at most the 5 newest messages of this reading, excluding the new question", async () => {
    const user = await seedUser(db);
    const reading = await completedReading(user.id);
    for (let i = 1; i <= 3; i++) await ask(auto(), reading.id, user.id, `hoi-tiep-${i}`, `fu-key-hist-${i}`);
    const fake = auto();

    await ask(fake, reading.id, user.id, "hoi-tiep-moi", "fu-key-hist-9");

    // 8 message (cặp ban đầu + 3 cặp hỏi tiếp) → 5 mới nhất: a1, u2, a2, u3, a3 — xếp cũ → mới.
    const input = fake.lastRequest?.input ?? "";
    expect((input.match(/<message /g) ?? []).length).toBe(5);
    expect(input).not.toContain("hoi-tiep-1");
    expect(input.indexOf("hoi-tiep-2")).toBeGreaterThan(-1);
    expect(input.indexOf("hoi-tiep-2")).toBeLessThan(input.indexOf("hoi-tiep-3"));
    expect(input.split("hoi-tiep-moi").length - 1).toBe(1);
  });

  it("FR-READ-015 same idempotency key twice -> 1 provider call, same stored message, usage zeros, no new rows", async () => {
    const user = await seedUser(db);
    const reading = await completedReading(user.id);
    const fake = auto();

    const first = answered(await ask(fake, reading.id, user.id, "Tình cảm sắp tới?", "fu-key-same"));
    const second = answered(await ask(fake, reading.id, user.id, "Tình cảm sắp tới?", "fu-key-same"));

    expect(fake.calls).toBe(1);
    expect(second.message).toEqual(first.message);
    expect(second.usage).toEqual({ input_tokens: 0, output_tokens: 0 });
    expect(await db.conversationMessage.count({ where: { readingId: reading.id } })).toBe(4);
    expect(await db.aiRequest.count({ where: { readingId: reading.id, requestType: "follow_up" } })).toBe(1);
  });

  it("concurrent requests with the same key -> provider called once", async () => {
    const user = await seedUser(db);
    const reading = await completedReading(user.id);
    const fake = scripted([{ auto: true, delayMs: 300 }]);

    const results = await Promise.all(
      Array.from({ length: 3 }, () => ask(fake, reading.id, user.id, "Hỏi đồng thời?", "fu-key-race")),
    );

    expect(fake.calls).toBe(1);
    expect(results.filter((r) => "message" in r)).not.toHaveLength(0);
    for (const r of results) if (!("message" in r)) expect(r).toEqual({ reading_id: reading.id, status: "processing" });
    expect(await db.conversationMessage.count({ where: { readingId: reading.id, idempotencyKey: "fu-key-race" } })).toBe(2);
  });

  it("FR-READ-016 5 successful follow-ups -> the 6th is 409 FOLLOW_UP_LIMIT_REACHED without calling the provider", async () => {
    const user = await seedUser(db);
    const reading = await completedReading(user.id);
    const fake = auto();
    for (let i = 1; i <= 5; i++) answered(await ask(fake, reading.id, user.id, `Câu hỏi tiếp số ${i}?`, `fu-key-lim-${i}`));

    const err = await appErrorOf(ask(fake, reading.id, user.id, "Câu hỏi thứ sáu?", "fu-key-lim-6"));
    expect(err.code).toBe("FOLLOW_UP_LIMIT_REACHED");
    expect(err.status).toBe(409);
    expect(fake.calls).toBe(5);
    expect(await db.conversationMessage.count({ where: { readingId: reading.id } })).toBe(12);
  });

  it("provider failure (timeout x3) -> 504 AI_TIMEOUT, user message removed, 3 FAILED ai_requests; retry with the same key succeeds", async () => {
    const user = await seedUser(db);
    const reading = await completedReading(user.id);
    const fake = scripted([timeout(), timeout(), timeout(), { auto: true }]);

    const err = await appErrorOf(ask(fake, reading.id, user.id, "Tài chính tháng sau?", "fu-key-fail"));
    expect(err.code).toBe("AI_TIMEOUT");
    expect(err.status).toBe(504);
    expect(err.details).toBeUndefined();
    expect(await db.conversationMessage.count({ where: { readingId: reading.id } })).toBe(2);
    const failed = await db.aiRequest.findMany({ where: { readingId: reading.id, requestType: "follow_up" }, orderBy: { attempt: "asc" } });
    expect(failed.map((r) => [r.attempt, r.status, r.errorCode, r.model, r.idempotencyKey])).toEqual([
      [1, "FAILED", "AI_TIMEOUT", "m-follow", "fu-key-fail"],
      [2, "FAILED", "AI_TIMEOUT", "m-follow", "fu-key-fail"],
      [3, "FAILED", "AI_TIMEOUT", "m-follow", "fu-key-fail"],
    ]);

    const retry = answered(await ask(fake, reading.id, user.id, "Tài chính tháng sau?", "fu-key-fail"));
    expect(retry.message.role).toBe("assistant");
    expect(fake.calls).toBe(4);
    expect(await db.conversationMessage.count({ where: { readingId: reading.id } })).toBe(4);
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).status).toBe("COMPLETED");
  });

  it("invalid output x3 -> 502 INVALID_OUTPUT and the user message is removed", async () => {
    const user = await seedUser(db);
    const reading = await completedReading(user.id);
    const bad: FakeStep = { text: "{\"answer\":\"\"}" };
    const fake = scripted([bad, bad, bad]);

    const err = await appErrorOf(ask(fake, reading.id, user.id, "Sức khoẻ tinh thần?", "fu-key-bad"));
    expect(err.code).toBe("INVALID_OUTPUT");
    expect(err.status).toBe(502);
    expect(await db.conversationMessage.count({ where: { readingId: reading.id } })).toBe(2);
  });

  it("non-timeout provider error -> 502 AI_UNAVAILABLE", async () => {
    const user = await seedUser(db);
    const reading = await completedReading(user.id);
    const fake = scripted([{ error: new ProviderError("AI_BAD_REQUEST", { status: 400 }) }]);
    const err = await appErrorOf(ask(fake, reading.id, user.id, "Hỏi tiếp?", "fu-key-400"));
    expect(err.code).toBe("AI_UNAVAILABLE");
    expect(fake.calls).toBe(1);
  });

  it("PENDING reading -> 409 READING_NOT_COMPLETED, 0 calls, no message", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id);
    const fake = scripted([]);
    const err = await appErrorOf(ask(fake, reading.id, user.id, "Hỏi tiếp?", "fu-key-pend"));
    expect(err.code).toBe("READING_NOT_COMPLETED");
    expect(err.status).toBe(409);
    expect(fake.calls).toBe(0);
    expect(await db.conversationMessage.count()).toBe(0);
  });

  it("crisis follow-up -> 422 CRISIS_DETECTED with resources, 0 calls, no message, reading stays COMPLETED", async () => {
    const user = await seedUser(db);
    const reading = await completedReading(user.id);
    const fake = scripted([]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const err = await appErrorOf(ask(fake, reading.id, user.id, "Nếu kết quả xấu chắc tôi tự tử mất", "fu-key-cris"));
    expect(err.code).toBe("CRISIS_DETECTED");
    expect(err.status).toBe(422);
    expect(err.details).toEqual({ resources: SUPPORT_RESOURCES });
    expect(fake.calls).toBe(0);
    expect(await db.conversationMessage.count({ where: { readingId: reading.id } })).toBe(2);
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).status).toBe("COMPLETED");

    // MINOR-5: sự kiện crisis không mang id nào nối được về reading/user (R5).
    const crisis = loggedEntries(warn).filter((e) => e.event === "follow_up.crisis_blocked");
    expect(crisis).toHaveLength(1);
    expect(crisis[0]).toMatchObject({ route: "readings.follow_up" });
    expect(crisis[0]).not.toHaveProperty("readingId");
    expect(crisis[0]).not.toHaveProperty("userId");
  });

  // Review fix 2026-12-23 (R4, FR-READ-020, DESIGN §10): trước mỗi follow-up kiểm lại câu hỏi gốc + bối cảnh gốc
  // (bộ từ khoá có thể đổi sau khi reading đã COMPLETED). Dữ liệu khủng hoảng được ghi thẳng vào DB sau khi
  // reading COMPLETED để mô phỏng đúng tình huống đó.
  it.each([
    ["original context", { context: "Từ khi mất việc tôi chỉ muốn tự tử cho xong." }],
    ["original question", { question: "Nếu không có lối thoát chắc tôi tự tử mất?" }],
    ["phrase split across original question and context", { question: "Dạo này tôi chỉ muốn", context: "chết thôi, không thiết gì nữa." }],
  ] as const)(
    "crisis %s on a COMPLETED reading + harmless follow-up -> 422 with resources, 0 provider calls, no message, no quota",
    async (_label, crisis) => {
      const user = await seedUser(db);
      const reading = await completedReading(user.id, "Công việc tháng tới của tôi thế nào?", "Tôi mới chuyển sang nhóm mới.");
      await db.reading.update({ where: { id: reading.id }, data: crisis });
      const aiRequestsBefore = await db.aiRequest.count({ where: { userId: user.id } });
      const fake = scripted([]);
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

      const err = await appErrorOf(ask(fake, reading.id, user.id, "Tôi nên chuẩn bị gì cho tuần tới?", "fu-key-orig-crisis"));

      expect(err.code).toBe("CRISIS_DETECTED");
      expect(err.status).toBe(422);
      expect(err.details).toEqual({ resources: SUPPORT_RESOURCES });
      expect(fake.calls).toBe(0);
      expect(await db.conversationMessage.count({ where: { readingId: reading.id } })).toBe(2);
      expect(await db.aiRequest.count({ where: { userId: user.id } })).toBe(aiRequestsBefore);
      expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).status).toBe("COMPLETED");
      const blocked = loggedEntries(warn).filter((e) => e.event === "follow_up.crisis_blocked");
      expect(blocked).toHaveLength(1);
      expect(blocked[0]).not.toHaveProperty("readingId");
      expect(blocked[0]).not.toHaveProperty("userId");
    },
  );

  it("two-user: B asking on A's reading -> 404 NOT_FOUND, nothing written", async () => {
    const a = await seedUser(db);
    const b = await seedUser(db);
    const reading = await completedReading(a.id);
    const fake = scripted([]);
    const err = await appErrorOf(ask(fake, reading.id, b.id, "Hỏi trộm?", "fu-key-b-xx"));
    expect(err.code).toBe("NOT_FOUND");
    expect(fake.calls).toBe(0);
    expect(await db.conversationMessage.count({ where: { readingId: reading.id } })).toBe(2);
    expect(await db.conversationMessage.count({ where: { userId: b.id } })).toBe(0);
  });

  it("same key in flight (< 120 s, no answer) -> 202 processing; stale (> 120 s) -> reclaimed and answered", async () => {
    const user = await seedUser(db);
    const reading = await completedReading(user.id);
    await db.conversationMessage.create({
      data: { userId: user.id, readingId: reading.id, role: "user", content: "Đang xử lý?", idempotencyKey: "fu-key-flight", createdAt: new Date(Date.now() - 5_000) },
    });
    await db.conversationMessage.create({
      data: { userId: user.id, readingId: reading.id, role: "user", content: "Bị bỏ dở?", idempotencyKey: "fu-key-stale", createdAt: new Date(Date.now() - 5 * 60_000) },
    });
    const fake = auto();

    expect(await ask(fake, reading.id, user.id, "Đang xử lý?", "fu-key-flight")).toEqual({ reading_id: reading.id, status: "processing" });
    expect(fake.calls).toBe(0);

    const res = answered(await ask(fake, reading.id, user.id, "Bị bỏ dở?", "fu-key-stale"));
    expect(res.message.role).toBe("assistant");
    expect(fake.calls).toBe(1);
    expect(await db.conversationMessage.count({ where: { readingId: reading.id, idempotencyKey: "fu-key-stale" } })).toBe(2);
  });

  it("AI not configured -> 503 AI_NOT_CONFIGURED, nothing written", async () => {
    const user = await seedUser(db);
    const reading = await completedReading(user.id);
    const fake = scripted([]);
    const err = await appErrorOf(ask(fake, reading.id, user.id, "Hỏi tiếp?", "fu-key-503", { ai: { enabled: false, reason: "missing_model" } }));
    expect(err.code).toBe("AI_NOT_CONFIGURED");
    expect(err.status).toBe(503);
    expect(await db.conversationMessage.count({ where: { readingId: reading.id } })).toBe(2);
  });

  it("quota exhausted -> 429 AI_QUOTA_EXCEEDED, nothing written, 0 calls", async () => {
    const user = await seedUser(db);
    const reading = await completedReading(user.id);
    const fake = scripted([]);
    const err = await appErrorOf(ask(fake, reading.id, user.id, "Hỏi tiếp?", "fu-key-429", { ai: testAiConfig({ maxRequestsPerUser: 1 }) }));
    expect(err.code).toBe("AI_QUOTA_EXCEEDED");
    expect(err.status).toBe(429);
    expect(fake.calls).toBe(0);
    expect(await db.conversationMessage.count({ where: { readingId: reading.id } })).toBe(2);
  });

  it("token budget too small -> 502 TOKEN_BUDGET_EXCEEDED, 0 calls, nothing written, reading stays COMPLETED", async () => {
    const user = await seedUser(db);
    const reading = await completedReading(user.id);
    const fake = scripted([]);
    const err = await appErrorOf(ask(fake, reading.id, user.id, "Hỏi tiếp?", "fu-key-tok", { ai: testAiConfig({ maxInputTokens: 50 }) }));
    expect(err.code).toBe("TOKEN_BUDGET_EXCEEDED");
    expect(fake.calls).toBe(0);
    expect(await db.conversationMessage.count({ where: { readingId: reading.id } })).toBe(2);
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).status).toBe("COMPLETED");
  });
});

describe("follow-up service — ai_requests lifecycle and cost caps (R6, R12)", () => {
  it("MAJOR-1 global cap reached -> 503 AI_DAILY_CAP_REACHED, 0 calls, no message written, reading stays COMPLETED", async () => {
    const user = await seedUser(db);
    const reading = await completedReading(user.id); // 1 dòng ai_requests hôm nay
    await seedAiRequests(db, null, 1);
    const fake = scripted([]);

    const err = await appErrorOf(ask(fake, reading.id, user.id, "Hỏi tiếp?", "fu-key-cap", { ai: testAiConfig({ maxRequestsPerDay: 2 }) }));

    expect(err.code).toBe("AI_DAILY_CAP_REACHED");
    expect(err.status).toBe(503);
    expect(fake.calls).toBe(0);
    expect(await db.conversationMessage.count({ where: { readingId: reading.id } })).toBe(2);
    expect(await db.aiRequest.count()).toBe(2);
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).status).toBe("COMPLETED");
  });

  it("MAJOR-3 reading deleted while the follow-up call is in flight -> exactly one follow_up row, STARTED during the call, then SUCCEEDED with reading_id NULL", async () => {
    const user = await seedUser(db);
    const reading = await completedReading(user.id);
    const fake = scripted([{ auto: true, delayMs: 300 }]);

    const pending = ask(fake, reading.id, user.id, "Tuần sau thì sao?", "fu-key-del").then(
      () => null,
      (error: unknown) => error,
    );
    await waitFor(() => fake.calls === 1);
    const during = await db.aiRequest.findMany({ where: { requestType: "follow_up" } });
    expect(during.map((r) => [r.status, r.readingId, r.userId])).toEqual([["STARTED", reading.id, user.id]]);
    await deleteReading(db, reading.id, user.id);
    const error = await pending;

    expect(error).not.toBeNull();
    const rows = await db.aiRequest.findMany({ where: { requestType: "follow_up" } });
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(during[0].id);
    // Xoá reading gỡ cả reading_id và idempotency_key khỏi ai_requests (review m5, R5) — bản ghi chi phí vẫn giữ.
    expect(rows[0]).toMatchObject({ readingId: null, userId: user.id, status: "SUCCEEDED", idempotencyKey: null });
    expect(rows[0].inputTokens).toBeGreaterThan(0);
    expect(await db.conversationMessage.count({ where: { userId: user.id } })).toBe(0);
  });
});
