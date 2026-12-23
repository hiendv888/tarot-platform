// Implements: FR-READ-001, FR-READ-003, FR-READ-004, FR-READ-010, FR-READ-011, FR-READ-016, FR-READ-019, FR-HIST-004, FR-ANA-001, FR-READ-020, FR-READ-021, FR-READ-024
// interpret trên PostgreSQL thật với FakeProvider inject qua deps (không gọi LLM thật): claim nguyên tử,
// fail closed, retry trên cùng lá, quota/limiter, safety, mỗi attempt một dòng ai_requests.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { AppError } from "@/lib/http/errors";
import { startOfVietnamDay } from "@/modules/ai/cost-guard";
import { askFollowUp } from "@/modules/ai/follow-up-service";
import { interpretReading, type InterpretDeps } from "@/modules/ai/interpretation-service";
import { ProviderError } from "@/modules/ai/provider";
import { AiNotConfiguredError } from "@/modules/ai/provider-factory";
import { FakeProvider, type FakeStep } from "@/modules/ai/providers/fake-provider";
import { INTERPRETATION_PROMPT_VERSION } from "@/modules/ai/prompts/interpretation.prompt";
import { SUPPORT_RESOURCES } from "@/modules/ai/support-resources";
import { deleteReading } from "@/modules/history/history-service";
import { listMessages } from "@/modules/history/reading-repository";
import { limitRule } from "@/modules/security/limits";
import { windowStartFor } from "@/modules/security/rate-limiter";
import { deleteUserData } from "@/modules/user/user-service";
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
const IP = "198.51.100.77";

function depsWith(fake: FakeProvider, overrides: Partial<InterpretDeps> = {}): InterpretDeps {
  return { db, provider: () => fake, ai: testAiConfig(), sleep: noSleep, random: () => 0, ...overrides };
}

const scripted = (steps: FakeStep[]) => FakeProvider.scripted(steps, { modelFor: testModelFor });
const auto = () => FakeProvider.auto({ modelFor: testModelFor });
const timeout = (): FakeStep => ({ error: new ProviderError("AI_TIMEOUT") });

/** Output v3 hợp lệ cho đúng các lá đã rút của reading (đọc từ snapshot), với summary/advice tuỳ ý. */
async function outputFor(client: PrismaClient, readingId: string, summary: string, advice: string): Promise<string> {
  const rows = await client.readingCard.findMany({ where: { readingId }, orderBy: { displayOrder: "asc" } });
  const cards = rows.map((r) => r.snapshot as { nameEn: string; position: string; orientation: string });
  return JSON.stringify({
    summary,
    cards_analysis: cards.map((c) => ({
      card_name: c.nameEn,
      position: c.position,
      orientation: c.orientation,
      interpretation: "Một góc nhìn để bạn suy ngẫm.",
    })),
    overall_interpretation: "Các lá nối thành một câu chuyện.",
    positive_aspects: ["Điểm thuận lợi.", "Điểm thuận lợi khác."],
    challenges: ["Thách thức.", "Thách thức khác."],
    advice,
    reflection_questions: ["Điều gì quan trọng với bạn?", "Bước nhỏ nào bạn làm được?"],
  });
}

async function appErrorOf(p: Promise<unknown>): Promise<AppError> {
  const err = await p.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  return err as AppError;
}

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

describe("interpret service", () => {
  it("TC01 interpret PENDING -> completed; reading COMPLETED with prompt_version + model; 1 ai_requests SUCCEEDED; 2 messages", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id, { question: "Tháng tới công việc của tôi ra sao?" });
    const fake = auto();

    const res = await interpretReading(depsWith(fake), { readingId: reading.id, userId: user.id, ip: IP, idempotencyKey: "interp-key-1" });

    expect(res.status).toBe("completed");
    if (res.status !== "completed") return;
    expect(res.reading_id).toBe(reading.id);
    expect(Object.keys(res.interpretation).sort()).toEqual(
      ["advice", "cards_analysis", "challenges", "overall_interpretation", "positive_aspects", "reflection_questions", "summary"],
    );
    expect(res.interpretation.cards_analysis).toHaveLength(3);
    expect(res.usage.input_tokens).toBeGreaterThan(0);
    expect(res.usage.output_tokens).toBeGreaterThan(0);
    expect(fake.calls).toBe(1);

    const row = await db.reading.findUniqueOrThrow({ where: { id: reading.id } });
    expect(row.status).toBe("COMPLETED");
    expect(row.promptVersion).toBe(INTERPRETATION_PROMPT_VERSION);
    expect(INTERPRETATION_PROMPT_VERSION).toBe("interpretation-v5");
    expect(row.model).toBe("m-read");
    expect(row.interpretation).toEqual(res.interpretation);
    expect(row.inputTokens).toBe(res.usage.input_tokens);
    expect(row.outputTokens).toBe(res.usage.output_tokens);
    expect(row.completedAt).not.toBeNull();
    expect(row.failureCount).toBe(0);

    const requests = await db.aiRequest.findMany({ where: { readingId: reading.id } });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      userId: user.id,
      requestType: "initial_interpretation",
      idempotencyKey: "interp-key-1",
      attempt: 1,
      promptVersion: INTERPRETATION_PROMPT_VERSION,
      model: "m-read",
      status: "SUCCEEDED",
      errorCode: null,
    });
    expect(requests[0].inputTokens).toBeGreaterThan(0);
    expect(requests[0].outputTokens).toBeGreaterThan(0);

    const messages = await listMessages(db, reading.id, user.id);
    expect(messages?.map((m) => ({ role: m.role, content: m.content }))).toEqual([
      { role: "user", content: "Tháng tới công việc của tôi ra sao?" },
      { role: "assistant", content: `${res.interpretation.summary}\n\n${res.interpretation.advice}` },
    ]);
  });

  it("TC02 five concurrent interprets -> provider called exactly once; others 202 or the same completed content", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id);
    const fake = scripted([{ auto: true, delayMs: 300 }]);
    const deps = depsWith(fake);

    const results = await Promise.all(
      Array.from({ length: 5 }, () => interpretReading(deps, { readingId: reading.id, userId: user.id, ip: IP })),
    );

    expect(fake.calls).toBe(1);
    const completed = results.filter((r) => r.status === "completed");
    expect(completed.length).toBeGreaterThanOrEqual(1);
    for (const r of results) expect(["completed", "interpreting"]).toContain(r.status);
    const contents = new Set(completed.map((r) => JSON.stringify(r.status === "completed" ? r.interpretation : null)));
    expect(contents.size).toBe(1);
    expect(await db.aiRequest.count({ where: { readingId: reading.id } })).toBe(1);
    expect(await db.conversationMessage.count({ where: { readingId: reading.id } })).toBe(2);
  });

  it("interpret on a COMPLETED reading returns the stored interpretation with 0 provider calls and no quota use", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id);
    const first = await interpretReading(depsWith(auto()), { readingId: reading.id, userId: user.id, ip: IP });
    const fake = scripted([]);

    const again = await interpretReading(depsWith(fake), { readingId: reading.id, userId: user.id, ip: IP });

    expect(fake.calls).toBe(0);
    expect(again).toEqual(first);
    expect(await db.aiRequest.count()).toBe(1);
    expect(await db.conversationMessage.count({ where: { readingId: reading.id } })).toBe(2);
  });

  it("TC03 timeout x3 -> 504 AI_TIMEOUT, FAILED with failure_count 1, 3 FAILED ai_requests; a later interpret completes on byte-identical cards", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id);
    const before = await cardRows(db, reading.id);
    const fake = scripted([timeout(), timeout(), timeout()]);

    const err = await appErrorOf(interpretReading(depsWith(fake), { readingId: reading.id, userId: user.id, ip: IP }));
    expect(err.code).toBe("AI_TIMEOUT");
    expect(err.status).toBe(504);
    expect(err.details).toBeUndefined();
    expect(fake.calls).toBe(3);

    const failed = await db.reading.findUniqueOrThrow({ where: { id: reading.id } });
    expect(failed).toMatchObject({ status: "FAILED", failureCount: 1, lastErrorCode: "AI_TIMEOUT", interpretation: null });
    const attempts = await db.aiRequest.findMany({ where: { readingId: reading.id }, orderBy: { attempt: "asc" } });
    expect(attempts.map((a) => [a.attempt, a.status, a.errorCode, a.model])).toEqual([
      [1, "FAILED", "AI_TIMEOUT", "m-read"],
      [2, "FAILED", "AI_TIMEOUT", "m-read"],
      [3, "FAILED", "AI_TIMEOUT", "m-read"],
    ]);
    expect(await db.conversationMessage.count({ where: { readingId: reading.id } })).toBe(0);

    const retry = await interpretReading(depsWith(auto()), { readingId: reading.id, userId: user.id, ip: IP });
    expect(retry.status).toBe("completed");
    const done = await db.reading.findUniqueOrThrow({ where: { id: reading.id } });
    expect(done).toMatchObject({ status: "COMPLETED", failureCount: 1 });
    expect(await cardRows(db, reading.id)).toBe(before);
    expect(await db.reading.count({ where: { userId: user.id } })).toBe(1);
  });

  it("three failed interprets -> 4th returns 409 RETRY_LIMIT_REACHED without calling the provider", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id);
    for (let i = 1; i <= 3; i++) {
      const err = await appErrorOf(
        interpretReading(depsWith(scripted([timeout(), timeout(), timeout()])), { readingId: reading.id, userId: user.id, ip: IP }),
      );
      expect(err.code).toBe("AI_TIMEOUT");
      expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).failureCount).toBe(i);
    }
    const fake = scripted([]);
    const err = await appErrorOf(interpretReading(depsWith(fake), { readingId: reading.id, userId: user.id, ip: IP }));
    expect(err.code).toBe("RETRY_LIMIT_REACHED");
    expect(err.status).toBe(409);
    expect(fake.calls).toBe(0);
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).status).toBe("FAILED");
  });

  it("crisis question -> 422 CRISIS_DETECTED with support resources, BLOCKED_SAFETY, 0 provider calls; stays blocked", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id, { question: "Tôi không muốn sống nữa, có nên tự tử không?" });
    const fake = scripted([]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const err = await appErrorOf(interpretReading(depsWith(fake), { readingId: reading.id, userId: user.id, ip: IP }));
    expect(err.code).toBe("CRISIS_DETECTED");
    expect(err.status).toBe(422);
    expect(err.details).toEqual({ resources: SUPPORT_RESOURCES });
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).status).toBe("BLOCKED_SAFETY");

    const again = await appErrorOf(interpretReading(depsWith(fake), { readingId: reading.id, userId: user.id, ip: IP }));
    expect(again.code).toBe("CRISIS_DETECTED");
    expect(fake.calls).toBe(0);
    expect(await db.aiRequest.count()).toBe(0);

    // MINOR-5: sự kiện crisis không mang id nào nối được về reading/user (R5).
    const crisis = loggedEntries(warn).filter((e) => e.event === "reading.crisis_blocked");
    expect(crisis.length).toBeGreaterThanOrEqual(1);
    for (const e of crisis) {
      expect(e).toMatchObject({ route: "readings.interpret" });
      expect(e).not.toHaveProperty("readingId");
      expect(e).not.toHaveProperty("userId");
    }
  });

  it("crisis context (FR-READ-020) -> 422 CRISIS_DETECTED, BLOCKED_SAFETY, 0 provider calls, even with a safe question", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id, {
      question: "Mối quan hệ của tôi sẽ đi về đâu?",
      context: "Từ khi chia tay tôi chỉ muốn tự tử.",
    });
    const fake = scripted([]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const err = await appErrorOf(interpretReading(depsWith(fake), { readingId: reading.id, userId: user.id, ip: IP }));
    expect(err.code).toBe("CRISIS_DETECTED");
    expect(err.status).toBe(422);
    expect(err.details).toEqual({ resources: SUPPORT_RESOURCES });
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).status).toBe("BLOCKED_SAFETY");
    expect(fake.calls).toBe(0);
    expect(await db.aiRequest.count()).toBe(0);
    expect(await db.conversationMessage.count()).toBe(0);
    expect(loggedEntries(warn).map((e) => JSON.stringify(e)).join("\n")).not.toContain("chia tay");
  });

  it("a reading with a safe context completes; the stored user message is still only the question (FR-READ-020)", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id, {
      question: "Tháng tới công việc của tôi ra sao?",
      context: "Tôi vừa chuyển sang nhóm mới, sếp mới khá khó tính.",
    });
    const fake = auto();

    const res = await interpretReading(depsWith(fake), { readingId: reading.id, userId: user.id, ip: IP });
    expect(res.status).toBe("completed");
    expect(fake.calls).toBe(1);
    const messages = await listMessages(db, reading.id, user.id);
    expect(messages?.filter((m) => m.role === "user").map((m) => m.content)).toEqual(["Tháng tới công việc của tôi ra sao?"]);
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).context).toBe("Tôi vừa chuyển sang nhóm mới, sếp mới khá khó tính.");
    // FR-READ-020/021: bối cảnh vào prompt trong khối <user_context> riêng, sau câu hỏi, không vào instructions.
    const input = fake.lastRequest?.input ?? "";
    expect(input).toMatch(/<\/user_question>\n<user_context>\nTôi vừa chuyển sang nhóm mới, sếp mới khá khó tính\.\n<\/user_context>$/);
    expect(fake.lastRequest?.instructions).not.toContain("sếp mới khá khó tính");
  });

  it("FR-READ-021 default 55 s attempts (2 per interpret) -> timeout x2 -> 504 AI_TIMEOUT, FAILED, 2 FAILED ai_requests, no 3rd call", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id);
    const fake = scripted([timeout(), timeout(), { auto: true }]);

    const err = await appErrorOf(
      interpretReading(depsWith(fake, { ai: testAiConfig({ readingTimeoutMs: 55_000, readingMaxAttempts: 2 }) }), {
        readingId: reading.id,
        userId: user.id,
        ip: IP,
      }),
    );
    expect(err.code).toBe("AI_TIMEOUT");
    expect(fake.calls).toBe(2);
    for (const r of fake.requests) expect(r.request.timeoutMs).toBe(55_000);
    expect(await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).toMatchObject({ status: "FAILED", failureCount: 1 });
    const rows = await db.aiRequest.findMany({ where: { readingId: reading.id }, orderBy: { attempt: "asc" } });
    expect(rows.map((r) => [r.attempt, r.status, r.errorCode])).toEqual([
      [1, "FAILED", "AI_TIMEOUT"],
      [2, "FAILED", "AI_TIMEOUT"],
    ]);
  });

  it("quota: 30 ai_requests today (VN) -> 429 AI_QUOTA_EXCEEDED, reading stays PENDING, 0 calls", async () => {
    const now = new Date("2026-12-23T05:00:00.000Z"); // 12:00 giờ VN
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id);
    await db.aiRequest.createMany({
      data: Array.from({ length: 30 }, (_, i) => ({
        userId: user.id,
        requestType: "follow_up" as const,
        attempt: 1,
        promptVersion: "follow-up-v1",
        model: "m-follow",
        latencyMs: 10,
        status: "SUCCEEDED" as const,
        createdAt: new Date(now.getTime() - (i + 1) * 60_000),
      })),
    });
    const fake = scripted([]);

    const err = await appErrorOf(interpretReading(depsWith(fake), { readingId: reading.id, userId: user.id, ip: IP, now }));
    expect(err.code).toBe("AI_QUOTA_EXCEEDED");
    expect(err.status).toBe(429);
    expect(fake.calls).toBe(0);
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).status).toBe("PENDING");
  });

  it("quota counts only since 00:00 Asia/Ho_Chi_Minh: 30 requests from yesterday (VN) do not block", async () => {
    const now = new Date("2026-12-23T17:30:00.000Z"); // 00:30 ngày 24 giờ VN
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id);
    await db.aiRequest.createMany({
      data: Array.from({ length: 30 }, () => ({
        userId: user.id,
        requestType: "follow_up" as const,
        attempt: 1,
        promptVersion: "follow-up-v1",
        model: "m-follow",
        latencyMs: 10,
        status: "SUCCEEDED" as const,
        createdAt: new Date("2026-12-23T16:59:00.000Z"), // 23:59 ngày 23 giờ VN
      })),
    });
    const res = await interpretReading(depsWith(auto()), { readingId: reading.id, userId: user.id, ip: IP, now });
    expect(res.status).toBe("completed");
  });

  it("ai rate limit (20/10 min/user) exceeded -> 429 RATE_LIMITED, reading unchanged, 0 calls", async () => {
    const now = new Date();
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id);
    const rule = limitRule("ai_user", user.id);
    await db.rateLimitHit.create({ data: { key: rule.key, windowStart: windowStartFor(now, rule.windowSec), count: rule.limit } });
    const fake = scripted([]);

    const err = await appErrorOf(interpretReading(depsWith(fake), { readingId: reading.id, userId: user.id, ip: IP, now }));
    expect(err.code).toBe("RATE_LIMITED");
    expect(fake.calls).toBe(0);
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).status).toBe("PENDING");
  });

  it("FR-READ-019 INTERPRETING older than 120 s is reclaimed and completed", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id, { status: "INTERPRETING", interpretStartedAt: new Date(Date.now() - 5 * 60_000) });
    const fake = auto();
    const res = await interpretReading(depsWith(fake), { readingId: reading.id, userId: user.id, ip: IP });
    expect(res.status).toBe("completed");
    expect(fake.calls).toBe(1);
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).status).toBe("COMPLETED");
  });

  it("fresh INTERPRETING (< 120 s) -> 202 interpreting without calling the provider", async () => {
    const user = await seedUser(db);
    const startedAt = new Date(Date.now() - 10_000);
    const reading = await seedReading(db, user.id, { status: "INTERPRETING", interpretStartedAt: startedAt });
    const fake = scripted([]);
    const res = await interpretReading(depsWith(fake), { readingId: reading.id, userId: user.id, ip: IP });
    expect(res).toEqual({ reading_id: reading.id, status: "interpreting" });
    expect(fake.calls).toBe(0);
    const row = await db.reading.findUniqueOrThrow({ where: { id: reading.id } });
    expect(row.status).toBe("INTERPRETING");
    expect(row.interpretStartedAt?.toISOString()).toBe(startedAt.toISOString());
  });

  it("AI not configured -> 503 AI_NOT_CONFIGURED, reading stays PENDING, provider factory never invoked", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id);
    let factoryCalls = 0;
    const deps: InterpretDeps = {
      db,
      ai: { enabled: false, reason: "missing_api_key" },
      provider: () => {
        factoryCalls++;
        throw new AiNotConfiguredError("missing_api_key");
      },
      sleep: noSleep,
    };
    const err = await appErrorOf(interpretReading(deps, { readingId: reading.id, userId: user.id, ip: IP }));
    expect(err.code).toBe("AI_NOT_CONFIGURED");
    expect(err.status).toBe(503);
    expect(factoryCalls).toBe(0);
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).status).toBe("PENDING");
  });

  it("provider factory failing with AiNotConfiguredError -> 503 and reading stays PENDING", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id);
    const deps: InterpretDeps = {
      db,
      ai: testAiConfig({ provider: "openai" }),
      provider: () => {
        throw new AiNotConfiguredError("missing_api_key");
      },
      sleep: noSleep,
    };
    const err = await appErrorOf(interpretReading(deps, { readingId: reading.id, userId: user.id, ip: IP }));
    expect(err.code).toBe("AI_NOT_CONFIGURED");
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).status).toBe("PENDING");
  });

  it("history: of 12 older messages in other readings only the 5 newest are sent, oldest first; never this reading's or another user's", async () => {
    const user = await seedUser(db);
    const other = await seedUser(db);
    const r1 = await seedReading(db, user.id, { status: "COMPLETED" });
    const r2 = await seedReading(db, user.id, { status: "COMPLETED" });
    const current = await seedReading(db, user.id);
    const otherReading = await seedReading(db, other.id, { status: "COMPLETED" });
    const t0 = Date.parse("2026-12-20T08:00:00.000Z");
    await db.conversationMessage.createMany({
      data: Array.from({ length: 12 }, (_, i) => ({
        userId: user.id,
        readingId: i % 2 === 0 ? r1.id : r2.id,
        role: i % 2 === 0 ? "user" : "assistant",
        content: `hist-msg-${String(i + 1).padStart(2, "0")}`,
        createdAt: new Date(t0 + i * 60_000),
      })),
    });
    await db.conversationMessage.create({
      data: { userId: user.id, readingId: current.id, role: "user", content: "current-reading-msg", createdAt: new Date(t0 + 60 * 60_000) },
    });
    await db.conversationMessage.create({
      data: { userId: other.id, readingId: otherReading.id, role: "user", content: "other-user-msg", createdAt: new Date(t0 + 61 * 60_000) },
    });
    const fake = auto();

    await interpretReading(depsWith(fake), { readingId: current.id, userId: user.id, ip: IP });

    const input = fake.lastRequest?.input ?? "";
    const sent = [...input.matchAll(/hist-msg-(\d\d)/g)].map((m) => m[1]);
    expect(sent).toEqual(["08", "09", "10", "11", "12"]);
    expect(input).not.toContain("current-reading-msg");
    expect(input).not.toContain("other-user-msg");
    expect(fake.lastRequest?.instructions).not.toContain("hist-msg");
  });

  // Review fix 2026-12-23 (R5, FR-READ-020): message assistant (summary + advice, câu trả lời follow-up) của reading
  // có bối cảnh là bản diễn đạt lại bối cảnh đó — không được lan sang <previous_context> của reading khác. Câu hỏi
  // (message user) và message của reading không có bối cảnh vẫn được dùng (FR-READ-006).
  it("previous_context of reading B leaves out assistant messages of reading A that had a context", async () => {
    const user = await seedUser(db);
    const a = await seedReading(db, user.id, {
      question: "Câu hỏi của reading A về công việc?",
      context: "Tôi vừa chuyển sang nhóm của anh Khải ở phòng kế toán.",
    });
    const aDone = await interpretReading(depsWith(scripted([{ text: await outputFor(db, a.id, "Bạn vừa về nhóm của anh Khải ở phòng kế toán nên cần thời gian thích nghi.", "1. Hẹn anh Khải ở phòng kế toán một buổi trao đổi.") }])), {
      readingId: a.id,
      userId: user.id,
      ip: IP,
    });
    expect(aDone.status).toBe("completed");
    const followUp = await askFollowUp(
      depsWith(scripted([{ text: JSON.stringify({ answer: "Với anh Khải ở phòng kế toán, hãy chủ động hỏi việc." }) }])),
      { readingId: a.id, userId: user.id, ip: IP, question: "Tôi nên làm gì trong tuần này?", idempotencyKey: "fu-key-ctx-a1" },
    );
    expect("message" in followUp).toBe(true);
    const c = await seedReading(db, user.id, { question: "Câu hỏi của reading C không có bối cảnh?" });
    const cDone = await interpretReading(depsWith(scripted([{ text: await outputFor(db, c.id, "Tóm tắt reading C không có bối cảnh.", "1. Lời khuyên reading C.") }])), {
      readingId: c.id,
      userId: user.id,
      ip: IP,
    });
    expect(cDone.status).toBe("completed");
    const b = await seedReading(db, user.id, { question: "Câu hỏi của reading B?" });
    const fake = auto();

    const res = await interpretReading(depsWith(fake), { readingId: b.id, userId: user.id, ip: IP });

    expect(res.status).toBe("completed");
    const input = fake.lastRequest?.input ?? "";
    const previous = input.slice(input.indexOf("<previous_context>"), input.indexOf("</previous_context>"));
    expect(previous.length).toBeGreaterThan(0);
    expect(previous).not.toContain("Khải");
    expect(previous).not.toContain("phòng kế toán");
    // Câu hỏi của A, câu hỏi follow-up của A và cả cặp message của C vẫn là bối cảnh trước đây hợp lệ.
    expect(previous).toContain("Câu hỏi của reading A về công việc?");
    expect(previous).toContain("Tôi nên làm gì trong tuần này?");
    expect(previous).toContain("Câu hỏi của reading C không có bối cảnh?");
    expect(previous).toContain("Tóm tắt reading C không có bối cảnh.");
  });

  it("two-user: B interpreting A's reading gets 404 NOT_FOUND, A's reading untouched, 0 calls; non-UUID id -> 404", async () => {
    const a = await seedUser(db);
    const b = await seedUser(db);
    const reading = await seedReading(db, a.id);
    const fake = scripted([]);

    const err = await appErrorOf(interpretReading(depsWith(fake), { readingId: reading.id, userId: b.id, ip: IP }));
    expect(err.code).toBe("NOT_FOUND");
    expect(err.status).toBe(404);
    const bad = await appErrorOf(interpretReading(depsWith(fake), { readingId: "not-a-uuid", userId: b.id, ip: IP }));
    expect(bad.code).toBe("NOT_FOUND");
    expect(fake.calls).toBe(0);
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).status).toBe("PENDING");
    expect(await db.aiRequest.count()).toBe(0);
  });

  it("invalid output x3 -> 502 INVALID_OUTPUT, FAILED, 3 FAILED ai_requests that still record the tokens spent", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id);
    const bad: FakeStep = { text: "{\"summary\":\"thiếu trường\"}", usage: { input: 900, output: 40, cached: 0 } };
    const fake = scripted([bad, bad, bad]);

    const err = await appErrorOf(interpretReading(depsWith(fake), { readingId: reading.id, userId: user.id, ip: IP }));
    expect(err.code).toBe("INVALID_OUTPUT");
    expect(err.status).toBe(502);
    expect(await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).toMatchObject({
      status: "FAILED",
      lastErrorCode: "INVALID_OUTPUT",
      interpretation: null,
    });
    const rows = await db.aiRequest.findMany({ where: { readingId: reading.id } });
    expect(rows).toHaveLength(3);
    for (const r of rows) expect(r).toMatchObject({ status: "FAILED", errorCode: "INVALID_OUTPUT", inputTokens: 900, outputTokens: 40 });
  });

  it("one invalid output then a valid one -> completed; ai_requests FAILED(attempt 1) + SUCCEEDED(attempt 2); stored tokens = successful attempt", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id);
    const fake = scripted([{ text: "not json", usage: { input: 700, output: 5, cached: 0 } }, { auto: true }]);

    const res = await interpretReading(depsWith(fake), { readingId: reading.id, userId: user.id, ip: IP });
    expect(res.status).toBe("completed");
    const rows = await db.aiRequest.findMany({ where: { readingId: reading.id }, orderBy: { attempt: "asc" } });
    expect(rows.map((r) => [r.attempt, r.status, r.errorCode])).toEqual([
      [1, "FAILED", "INVALID_OUTPUT"],
      [2, "SUCCEEDED", null],
    ]);
    const row = await db.reading.findUniqueOrThrow({ where: { id: reading.id } });
    expect(row.inputTokens).toBe(rows[1].inputTokens);
    expect(row.outputTokens).toBe(rows[1].outputTokens);
  });

  it("non-retryable provider error (401) -> 1 call, 502 AI_UNAVAILABLE, last_error_code keeps the provider code", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id);
    const fake = scripted([{ error: new ProviderError("AI_AUTH_ERROR", { status: 401 }) }]);

    const err = await appErrorOf(interpretReading(depsWith(fake), { readingId: reading.id, userId: user.id, ip: IP }));
    expect(err.code).toBe("AI_UNAVAILABLE");
    expect(err.status).toBe(502);
    expect(fake.calls).toBe(1);
    expect(await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).toMatchObject({
      status: "FAILED",
      failureCount: 1,
      lastErrorCode: "AI_AUTH_ERROR",
    });
    expect(await db.aiRequest.count({ where: { readingId: reading.id, status: "FAILED", errorCode: "AI_AUTH_ERROR" } })).toBe(1);
  });

  it("deck content missing in a snapshot -> 502 DECK_CONTENT_MISSING, FAILED, no provider call, no ai_requests", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id, { brokenSnapshot: { nameEn: "The Fool" } });
    const fake = scripted([]);

    const err = await appErrorOf(interpretReading(depsWith(fake), { readingId: reading.id, userId: user.id, ip: IP }));
    expect(err.code).toBe("DECK_CONTENT_MISSING");
    expect(err.status).toBe(502);
    expect(fake.calls).toBe(0);
    expect(await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).toMatchObject({
      status: "FAILED",
      failureCount: 1,
      lastErrorCode: "DECK_CONTENT_MISSING",
    });
    expect(await db.aiRequest.count()).toBe(0);
  });

  it("token budget too small -> 502 TOKEN_BUDGET_EXCEEDED, FAILED, no provider call", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id);
    const fake = scripted([]);

    const err = await appErrorOf(
      interpretReading(depsWith(fake, { ai: testAiConfig({ maxInputTokens: 50 }) }), { readingId: reading.id, userId: user.id, ip: IP }),
    );
    expect(err.code).toBe("TOKEN_BUDGET_EXCEEDED");
    expect(fake.calls).toBe(0);
    expect(await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).toMatchObject({
      status: "FAILED",
      lastErrorCode: "TOKEN_BUDGET_EXCEEDED",
    });
  });

  it("provider request carries the interpretation output cap and timeout (not the follow-up ones) and only this reading's card tags", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id);
    const fake = auto();
    const ai = testAiConfig({ maxOutputTokens: 900, timeoutMs: 12_345, readingMaxOutputTokens: 2600, readingTimeoutMs: 54_321 });
    await interpretReading(depsWith(fake, { ai }), {
      readingId: reading.id,
      userId: user.id,
      ip: IP,
    });
    expect(fake.lastRequest).toMatchObject({ maxOutputTokens: 2600, timeoutMs: 54_321, schemaName: "tarot_interpretation" });
    expect((fake.lastRequest?.input.match(/<card /g) ?? []).length).toBe(3);
    expect(fake.lastRequest?.instructions).not.toContain(reading.question);
  });
});

/** db mà mọi UPDATE trên ai_requests đều lỗi (giả lập DB chập chờn đúng lúc ghi kết quả attempt). */
function failingAiRequestUpdates(base: PrismaClient): PrismaClient {
  const fail = () => Promise.reject(new Error("simulated ai_requests update failure"));
  return new Proxy(base, {
    get(target, prop) {
      const value: unknown = Reflect.get(target, prop);
      if (prop === "aiRequest") {
        return new Proxy(value as object, {
          get(model, p) {
            if (p === "update" || p === "updateMany") return fail;
            const v: unknown = Reflect.get(model, p);
            return typeof v === "function" ? v.bind(model) : v;
          },
        });
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

const settle = <T>(p: Promise<T>) =>
  p.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );

const todayCount = (where: { userId?: string | null } = {}) =>
  db.aiRequest.count({ where: { ...where, createdAt: { gte: startOfVietnamDay(new Date()) } } });

describe("interpret service — ai_requests lifecycle and cost caps (R6, R12)", () => {
  it("writes a STARTED ai_requests row before the provider answers, then updates that same row to SUCCEEDED with tokens + latency", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id);
    const fake = scripted([{ auto: true, delayMs: 300 }]);

    const pending = interpretReading(depsWith(fake), { readingId: reading.id, userId: user.id, ip: IP, idempotencyKey: "k-started" });
    await waitFor(() => fake.calls === 1);
    const during = await db.aiRequest.findMany({ where: { readingId: reading.id } });
    expect(during).toHaveLength(1);
    expect(during[0]).toMatchObject({
      userId: user.id,
      status: "STARTED",
      attempt: 1,
      requestType: "initial_interpretation",
      idempotencyKey: "k-started",
      promptVersion: INTERPRETATION_PROMPT_VERSION,
      model: "m-read",
      inputTokens: 0,
      outputTokens: 0,
      latencyMs: 0,
      errorCode: null,
    });

    const res = await pending;
    expect(res.status).toBe("completed");
    const after = await db.aiRequest.findMany({ where: { readingId: reading.id } });
    expect(after).toHaveLength(1);
    expect(after[0].id).toBe(during[0].id);
    expect(after[0]).toMatchObject({ status: "SUCCEEDED", latencyMs: 300, errorCode: null });
    expect(after[0].inputTokens).toBeGreaterThan(0);
  });

  it("MAJOR-3 reading deleted while the provider call is in flight -> exactly one row (reading_id NULL, user kept, SUCCEEDED) that still counts toward the user's quota", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id);
    const fake = scripted([{ auto: true, delayMs: 300 }]);

    const pending = settle(interpretReading(depsWith(fake), { readingId: reading.id, userId: user.id, ip: IP }));
    await waitFor(() => fake.calls === 1);
    await deleteReading(db, reading.id, user.id);
    const outcome = await pending;

    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.error).toBeInstanceOf(AppError);
      expect((outcome.error as AppError).code).toBe("NOT_FOUND");
    }
    const rows = await db.aiRequest.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ readingId: null, userId: user.id, status: "SUCCEEDED", attempt: 1, errorCode: null });
    expect(rows[0].inputTokens).toBeGreaterThan(0);
    expect(await db.reading.count({ where: { id: reading.id } })).toBe(0);
    expect(await db.conversationMessage.count()).toBe(0);

    // Dòng đã gỡ reading vẫn tính quota: trần 1/ngày ⇒ lần interpret kế tiếp bị chặn, 0 lời gọi.
    const next = await seedReading(db, user.id);
    const blocked = scripted([]);
    const err = await appErrorOf(
      interpretReading(depsWith(blocked, { ai: testAiConfig({ maxRequestsPerUser: 1 }) }), { readingId: next.id, userId: user.id, ip: IP }),
    );
    expect(err.code).toBe("AI_QUOTA_EXCEEDED");
    expect(blocked.calls).toBe(0);
  });

  it("MAJOR-3 user deleted while the provider call is in flight -> exactly one FAILED row with user_id and reading_id NULL, counted in the system-wide daily total", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id);
    const fake = scripted([{ error: new ProviderError("AI_AUTH_ERROR", { status: 401 }), delayMs: 300 }]);

    const pending = settle(interpretReading(depsWith(fake), { readingId: reading.id, userId: user.id, ip: IP }));
    await waitFor(() => fake.calls === 1);
    await deleteUserData(db, user.id);
    const outcome = await pending;

    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect((outcome.error as AppError).code).toBe("AI_UNAVAILABLE");
    const rows = await db.aiRequest.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: null, readingId: null, status: "FAILED", errorCode: "AI_AUTH_ERROR" });
    expect(await todayCount()).toBe(1);
    expect(await db.user.count({ where: { id: user.id } })).toBe(0);

    // Trần toàn hệ thống tính cả dòng của user đã xoá.
    const other = await seedUser(db);
    const otherReading = await seedReading(db, other.id);
    const blocked = scripted([]);
    const err = await appErrorOf(
      interpretReading(depsWith(blocked, { ai: testAiConfig({ maxRequestsPerDay: 1 }) }), {
        readingId: otherReading.id,
        userId: other.id,
        ip: IP,
      }),
    );
    expect(err.code).toBe("AI_DAILY_CAP_REACHED");
    expect(blocked.calls).toBe(0);
  });

  it("MINOR-2 quota race: 29 rows today + 5 concurrent interprets on 5 PENDING readings -> at most 1 provider call, <= 30 rows today, the rest 429 with readings untouched", async () => {
    const user = await seedUser(db);
    await seedAiRequests(db, user.id, 29);
    const readings = [];
    for (let i = 0; i < 5; i++) readings.push(await seedReading(db, user.id));
    const fake = scripted(Array.from({ length: 5 }, (): FakeStep => ({ auto: true, delayMs: 200 })));
    const deps = depsWith(fake);

    const outcomes = await Promise.all(readings.map((r) => settle(interpretReading(deps, { readingId: r.id, userId: user.id, ip: IP }))));

    expect(fake.calls).toBeLessThanOrEqual(1);
    expect(await todayCount({ userId: user.id })).toBeLessThanOrEqual(30);
    for (const [i, o] of outcomes.entries()) {
      if (o.ok) {
        expect(o.value.status).toBe("completed");
        continue;
      }
      expect(o.error).toBeInstanceOf(AppError);
      expect((o.error as AppError).code).toBe("AI_QUOTA_EXCEEDED");
      expect((o.error as AppError).status).toBe(429);
      const row = await db.reading.findUniqueOrThrow({ where: { id: readings[i].id } });
      expect(row).toMatchObject({ status: "PENDING", failureCount: 0, interpretStartedAt: null, lastErrorCode: null });
    }
    expect(outcomes.filter((o) => o.ok).length).toBe(fake.calls);
    expect(await db.aiRequest.count({ where: { status: "STARTED" } })).toBe(0);
  });

  it("each retry attempt reserves its own row: 28 rows today + timeouts -> 2 attempts, the 3rd is refused by the quota; 504 with the last provider error", async () => {
    const user = await seedUser(db);
    await seedAiRequests(db, user.id, 28);
    const reading = await seedReading(db, user.id);
    const fake = scripted([timeout(), timeout(), timeout()]);

    const err = await appErrorOf(interpretReading(depsWith(fake), { readingId: reading.id, userId: user.id, ip: IP }));

    expect(err.code).toBe("AI_TIMEOUT");
    expect(err.status).toBe(504);
    expect(fake.calls).toBe(2);
    const attempts = await db.aiRequest.findMany({ where: { readingId: reading.id }, orderBy: { attempt: "asc" } });
    expect(attempts.map((a) => [a.attempt, a.status, a.errorCode])).toEqual([
      [1, "FAILED", "AI_TIMEOUT"],
      [2, "FAILED", "AI_TIMEOUT"],
    ]);
    expect(await todayCount({ userId: user.id })).toBe(30);
    expect(await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).toMatchObject({
      status: "FAILED",
      failureCount: 1,
      lastErrorCode: "AI_TIMEOUT",
    });
  });

  it("MAJOR-1 global cap: AI_MAX_REQUESTS_PER_DAY rows today across users -> 503 AI_DAILY_CAP_REACHED, 0 calls, reading stays PENDING (or FAILED), count-only log", async () => {
    const someone = await seedUser(db);
    await seedAiRequests(db, someone.id, 2);
    await seedAiRequests(db, null, 1);
    const user = await seedUser(db);
    const pendingReading = await seedReading(db, user.id);
    const failedReading = await seedReading(db, user.id, { status: "FAILED", failureCount: 1 });
    const fake = scripted([]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const deps = depsWith(fake, { ai: testAiConfig({ maxRequestsPerDay: 3 }) });

    const err = await appErrorOf(interpretReading(deps, { readingId: pendingReading.id, userId: user.id, ip: IP }));
    expect(err.code).toBe("AI_DAILY_CAP_REACHED");
    expect(err.status).toBe(503);
    expect(err.message).toBe("Hệ thống đã đạt giới hạn luận giải hôm nay. Vui lòng quay lại vào ngày mai.");
    expect(err.details?.retryAfterSec).toBeGreaterThan(0);

    const again = await appErrorOf(interpretReading(deps, { readingId: failedReading.id, userId: user.id, ip: IP }));
    expect(again.code).toBe("AI_DAILY_CAP_REACHED");

    expect(fake.calls).toBe(0);
    expect(await db.aiRequest.count()).toBe(3);
    expect(await db.reading.findUniqueOrThrow({ where: { id: pendingReading.id } })).toMatchObject({ status: "PENDING", failureCount: 0 });
    expect(await db.reading.findUniqueOrThrow({ where: { id: failedReading.id } })).toMatchObject({ status: "FAILED", failureCount: 1 });

    const capLogs = loggedEntries(warn).filter((e) => e.event === "ai.daily_cap_reached");
    expect(capLogs.length).toBeGreaterThanOrEqual(1);
    for (const e of capLogs) {
      expect(e.count).toBe(3);
      expect(e).not.toHaveProperty("readingId");
      expect(e).not.toHaveProperty("userId");
    }
  });

  it("MAJOR-1 global cap race: cap 3 with 2 rows today, 3 users interpret concurrently -> at most 1 provider call, <= 3 rows, the rest 503 with readings PENDING", async () => {
    const someone = await seedUser(db);
    await seedAiRequests(db, someone.id, 2);
    const jobs = [];
    for (let i = 0; i < 3; i++) {
      const u = await seedUser(db);
      jobs.push({ userId: u.id, reading: await seedReading(db, u.id) });
    }
    const fake = scripted(Array.from({ length: 3 }, (): FakeStep => ({ auto: true, delayMs: 200 })));
    const deps = depsWith(fake, { ai: testAiConfig({ maxRequestsPerDay: 3 }) });

    const outcomes = await Promise.all(jobs.map((j) => settle(interpretReading(deps, { readingId: j.reading.id, userId: j.userId, ip: IP }))));

    expect(fake.calls).toBeLessThanOrEqual(1);
    expect(await todayCount()).toBeLessThanOrEqual(3);
    for (const [i, o] of outcomes.entries()) {
      if (o.ok) continue;
      expect((o.error as AppError).code).toBe("AI_DAILY_CAP_REACHED");
      expect((await db.reading.findUniqueOrThrow({ where: { id: jobs[i].reading.id } })).status).toBe("PENDING");
    }
  });

  it("final ai_requests update failing -> interpretation still completes, the STARTED row stays (counts toward quota), ai.request_update_failed logged with ids only", async () => {
    const user = await seedUser(db);
    const reading = await seedReading(db, user.id);
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const res = await interpretReading(depsWith(auto(), { db: failingAiRequestUpdates(db) }), { readingId: reading.id, userId: user.id, ip: IP });

    expect(res.status).toBe("completed");
    expect((await db.reading.findUniqueOrThrow({ where: { id: reading.id } })).status).toBe("COMPLETED");
    const rows = await db.aiRequest.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "STARTED", readingId: reading.id, userId: user.id });

    const failed = loggedEntries(errors).filter((e) => e.event === "ai.request_update_failed");
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ aiRequestId: rows[0].id, attempt: 1 });
    expect(JSON.stringify(failed[0])).not.toContain(reading.question);

    const next = await seedReading(db, user.id);
    const err = await appErrorOf(
      interpretReading(depsWith(scripted([]), { ai: testAiConfig({ maxRequestsPerUser: 1 }) }), { readingId: next.id, userId: user.id, ip: IP }),
    );
    expect(err.code).toBe("AI_QUOTA_EXCEEDED");
  });
});
