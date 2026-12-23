// Implements: FR-READ-013, FR-READ-015, FR-READ-016, FR-READ-018, FR-HIST-002, FR-SEC-009
// POST /api/v1/readings/{id}/follow-up qua route handler thật + PostgreSQL thật. getProvider được thay bằng
// FakeProvider (không gọi OpenAI); cấu hình AI đọc từ env như production.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ai = vi.hoisted(() => ({ getProvider: vi.fn() }));

vi.mock("next/headers", async () => (await import("@/tests/helpers/cookies")).nextHeadersMock);
vi.mock("@/lib/db", async () => ({ getDb: (await import("@/tests/helpers/db")).testDb }));
vi.mock("@/modules/ai/provider-factory", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/ai/provider-factory")>()),
  getProvider: ai.getProvider,
}));

import { POST as followUpRoute, maxDuration } from "@/app/api/v1/readings/[id]/follow-up/route";
import { POST as interpretRoute } from "@/app/api/v1/readings/[id]/interpret/route";
import { POST as postSession } from "@/app/api/v1/session/route";
import { aiConfig, resetConfigCache, type AppConfig } from "@/lib/config";
import { FakeProvider } from "@/modules/ai/providers/fake-provider";
import { closeDb, resetDb, testDb, TEST_DATABASE_URL } from "@/tests/helpers/db";
import { callRoute } from "@/tests/helpers/route";
import { seedReading } from "@/tests/helpers/reading-fixtures";

const db = testDb();
const SECRET = "lane-h-follow-up-route-secret-0123456789abcdef";
const AI_ENV = ["AI_PROVIDER", "OPENAI_API_KEY", "OPENAI_MODEL", "OPENAI_MODEL_READING", "OPENAI_MODEL_FOLLOWUP"] as const;
const ENV_KEYS = ["ANONYMOUS_SESSION_SECRET", "DATABASE_URL", ...AI_ENV] as const;
const savedEnv: Record<string, string | undefined> = {};
let calls = 0;

/** getProvider thật bị thay bằng FakeProvider.auto với modelFor của cấu hình hiện hành; đếm lời gọi LLM. */
function useAutoFake(): void {
  ai.getProvider.mockImplementation((cfg: AppConfig) => {
    const c = aiConfig(cfg);
    if (!c.enabled) throw new Error("test: AI disabled but getProvider called");
    const fake = FakeProvider.auto({ modelFor: c.modelFor });
    const wrap = <K extends "interpret" | "followUp">(k: K) => {
      const original = fake[k].bind(fake);
      fake[k] = ((req) => {
        calls++;
        return original(req);
      }) as FakeProvider[K];
    };
    wrap("interpret");
    wrap("followUp");
    return fake;
  });
}

async function newSession(ip: string) {
  const r = await callRoute(postSession, { method: "POST", path: "/api/v1/session", ip });
  const body = (await r.json()) as { user: { id: string } };
  return { sid: r.sessionCookie!.value, id: body.user.id };
}

const followUp = (id: string, sid: string | undefined, body: unknown) =>
  callRoute(followUpRoute, { method: "POST", path: `/api/v1/readings/${id}/follow-up`, sid, params: { id }, body });

async function completedReadingFor(s: { sid: string; id: string }) {
  const reading = await seedReading(db, s.id);
  const r = await callRoute(interpretRoute, { method: "POST", path: `/api/v1/readings/${reading.id}/interpret`, sid: s.sid, params: { id: reading.id } });
  expect(r.status).toBe(200);
  return reading;
}

beforeEach(async () => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  process.env.ANONYMOUS_SESSION_SECRET = SECRET;
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  for (const k of AI_ENV) delete process.env[k];
  process.env.AI_PROVIDER = "fake";
  resetConfigCache();
  ai.getProvider.mockReset();
  calls = 0;
  useAutoFake();
  await resetDb(db);
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  resetConfigCache();
});
afterAll(async () => {
  await resetDb(db);
  await closeDb();
});

describe("POST /api/v1/readings/{id}/follow-up", () => {
  it("declares maxDuration = 120 s", () => {
    expect(maxDuration).toBe(120);
  });

  it("200 with the exact contract shape and private no-store; same key again returns the same message with usage zeros", async () => {
    const s = await newSession("198.51.100.101");
    const reading = await completedReadingFor(s);
    const callsAfterInterpret = calls;

    const r = await followUp(reading.id, s.sid, { question: "  Tôi nên chú ý điều gì?  ", idempotency_key: "ui-fu-0001" });

    expect(r.status).toBe(200);
    expect(r.res.headers.get("cache-control")).toBe("private, no-store");
    const body = (await r.json()) as { reading_id: string; message: Record<string, unknown>; usage: Record<string, number> };
    expect(Object.keys(body).sort()).toEqual(["message", "reading_id", "usage"]);
    expect(body.reading_id).toBe(reading.id);
    expect(Object.keys(body.message).sort()).toEqual(["content", "created_at", "id", "role"]);
    expect(body.message.role).toBe("assistant");
    expect(Object.keys(body.usage).sort()).toEqual(["input_tokens", "output_tokens"]);
    expect(calls - callsAfterInterpret).toBe(1);
    const userMsg = await db.conversationMessage.findFirstOrThrow({ where: { readingId: reading.id, idempotencyKey: "ui-fu-0001", role: "user" } });
    expect(userMsg.content).toBe("Tôi nên chú ý điều gì?");

    const again = await followUp(reading.id, s.sid, { question: "Tôi nên chú ý điều gì?", idempotency_key: "ui-fu-0001" });
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ ...body, usage: { input_tokens: 0, output_tokens: 0 } });
    expect(calls - callsAfterInterpret).toBe(1);
  });

  it("202 { reading_id, status: processing } while the same key is in flight", async () => {
    const s = await newSession("198.51.100.102");
    const reading = await completedReadingFor(s);
    await db.conversationMessage.create({
      data: { userId: s.id, readingId: reading.id, role: "user", content: "Đang chờ?", idempotencyKey: "ui-fu-flight" },
    });
    const r = await followUp(reading.id, s.sid, { question: "Đang chờ?", idempotency_key: "ui-fu-flight" });
    expect(r.status).toBe(202);
    expect(await r.json()).toEqual({ reading_id: reading.id, status: "processing" });
  });

  it("400 VALIDATION_ERROR for blank/oversized question and missing/short/long idempotency_key; nothing written", async () => {
    const s = await newSession("198.51.100.103");
    const reading = await completedReadingFor(s);
    const bodies = [
      { question: "   ", idempotency_key: "ui-fu-valid" },
      { question: "x".repeat(501), idempotency_key: "ui-fu-valid" },
      { question: "Hợp lệ?" },
      { question: "Hợp lệ?", idempotency_key: "short" },
      { question: "Hợp lệ?", idempotency_key: "k".repeat(101) },
      // Review m5 (R5): key được lưu vào DB — chỉ [A-Za-z0-9:_-], không văn bản tự do.
      { question: "Hợp lệ?", idempotency_key: "câu hỏi riêng tư" },
      { question: "Hợp lệ?", idempotency_key: "ui fu valid key" },
    ];
    for (const body of bodies) {
      const r = await followUp(reading.id, s.sid, body);
      expect(r.status).toBe(400);
      expect(((await r.json()) as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
    }
    expect(await db.conversationMessage.count({ where: { readingId: reading.id } })).toBe(2);
  });

  it("404 identical for another user's reading, no session and a non-UUID id", async () => {
    const a = await newSession("198.51.100.104");
    const b = await newSession("198.51.100.105");
    const reading = await completedReadingFor(a);
    const before = calls;
    const body = { question: "Hỏi tiếp?", idempotency_key: "ui-fu-404x" };
    for (const r of [await followUp(reading.id, b.sid, body), await followUp(reading.id, undefined, body), await followUp("abc", a.sid, body)]) {
      expect(r.status).toBe(404);
      expect(await r.json()).toEqual({ error: { code: "NOT_FOUND", message: "Không tìm thấy." } });
    }
    expect(calls).toBe(before);
    expect(await db.conversationMessage.count({ where: { readingId: reading.id } })).toBe(2);
  });

  it("409 READING_NOT_COMPLETED for a PENDING reading", async () => {
    const s = await newSession("198.51.100.106");
    const reading = await seedReading(db, s.id);
    const r = await followUp(reading.id, s.sid, { question: "Hỏi tiếp?", idempotency_key: "ui-fu-409x" });
    expect(r.status).toBe(409);
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("READING_NOT_COMPLETED");
    expect(calls).toBe(0);
  });

  it("FR-READ-018 OPENAI_MODEL_READING=m-read / OPENAI_MODEL_FOLLOWUP=m-follow -> ai_requests record m-read then m-follow", async () => {
    process.env.AI_PROVIDER = "openai";
    process.env.OPENAI_API_KEY = "test-openai-key-placeholder";
    process.env.OPENAI_MODEL_READING = "m-read";
    process.env.OPENAI_MODEL_FOLLOWUP = "m-follow";
    resetConfigCache();
    const s = await newSession("198.51.100.107");
    const reading = await completedReadingFor(s);
    const r = await followUp(reading.id, s.sid, { question: "Hỏi tiếp?", idempotency_key: "ui-fu-model" });
    expect(r.status).toBe(200);
    const rows = await db.aiRequest.findMany({ where: { readingId: reading.id }, orderBy: { createdAt: "asc" } });
    expect(rows.map((x) => [x.requestType, x.model])).toEqual([
      ["initial_interpretation", "m-read"],
      ["follow_up", "m-follow"],
    ]);
  });
});
