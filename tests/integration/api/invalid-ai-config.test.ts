// Implements: FR-OPS-002, FR-READ-018
// Review fix 2026-12-23: biến env riêng của AI sai (timeout luận giải vượt ngân sách route, trần output không hợp lệ)
// chỉ tắt AI — route AI trả 503 AI_NOT_CONFIGURED như khi AI chưa cấu hình, còn session, tạo reading, lịch sử,
// xoá dữ liệu vẫn chạy (không ConfigError → 503 SERVICE_UNAVAILABLE cho cả app). Không gọi LLM thật.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", async () => (await import("@/tests/helpers/cookies")).nextHeadersMock);
vi.mock("@/lib/db", async () => ({ getDb: (await import("@/tests/helpers/db")).testDb }));

import { POST as followUpRoute } from "@/app/api/v1/readings/[id]/follow-up/route";
import { POST as interpretRoute } from "@/app/api/v1/readings/[id]/interpret/route";
import { GET as listRoute, POST as createRoute } from "@/app/api/v1/readings/route";
import { POST as postSession } from "@/app/api/v1/session/route";
import { DELETE as deleteMe } from "@/app/api/v1/users/me/route";
import { resetConfigCache } from "@/lib/config";
import { closeDb, resetDb, testDb, TEST_DATABASE_URL } from "@/tests/helpers/db";
import { seedReading } from "@/tests/helpers/reading-fixtures";
import { callRoute } from "@/tests/helpers/route";

const db = testDb();
const SECRET = "invalid-ai-config-route-secret-0123456789abcdef";
const ENV_KEYS = [
  "ANONYMOUS_SESSION_SECRET",
  "DATABASE_URL",
  "AI_PROVIDER",
  "OPENAI_TIMEOUT_MS_READING",
  "OPENAI_MAX_OUTPUT_TOKENS_READING",
] as const;
const savedEnv: Record<string, string | undefined> = {};

type ErrorBody = { error: { code: string } };

beforeEach(async () => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  process.env.ANONYMOUS_SESSION_SECRET = SECRET;
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  process.env.AI_PROVIDER = "fake";
  // Hai giá trị AI sai: timeout một attempt đã vượt maxDuration của route, trần output không phải số nguyên dương.
  process.env.OPENAI_TIMEOUT_MS_READING = "200000";
  process.env.OPENAI_MAX_OUTPUT_TOKENS_READING = "not-a-number";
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

describe("invalid AI-only env (FR-OPS-002)", () => {
  it("session, create reading, history list and delete-my-data keep working (200/201/200/204)", async () => {
    const session = await callRoute(postSession, { method: "POST", path: "/api/v1/session", ip: "198.51.100.120" });
    expect(session.status).toBe(200);
    const sid = session.sessionCookie!.value;

    const created = await callRoute(createRoute, {
      method: "POST",
      path: "/api/v1/readings",
      sid,
      body: { question: "Công việc tháng tới của tôi thế nào?", topic: "career", spread_type: "one_card" },
    });
    expect(created.status).toBe(201);

    const list = await callRoute(listRoute, { method: "GET", path: "/api/v1/readings", sid });
    expect(list.status).toBe(200);
    expect(((await list.json()) as { readings: unknown[] }).readings).toHaveLength(1);

    const deleted = await callRoute(deleteMe, { method: "DELETE", path: "/api/v1/users/me", sid });
    expect(deleted.status).toBe(204);
    expect(await db.reading.count()).toBe(0);
  });

  it("interpret -> 503 AI_NOT_CONFIGURED, reading stays PENDING, no ai_requests; follow-up -> 503 too", async () => {
    const session = await callRoute(postSession, { method: "POST", path: "/api/v1/session", ip: "198.51.100.121" });
    const sid = session.sessionCookie!.value;
    const userId = ((await session.json()) as { user: { id: string } }).user.id;
    const pending = await seedReading(db, userId);

    const r = await callRoute(interpretRoute, {
      method: "POST",
      path: `/api/v1/readings/${pending.id}/interpret`,
      sid,
      params: { id: pending.id },
    });
    expect(r.status).toBe(503);
    expect(((await r.json()) as ErrorBody).error.code).toBe("AI_NOT_CONFIGURED");
    expect((await db.reading.findUniqueOrThrow({ where: { id: pending.id } })).status).toBe("PENDING");
    expect(await db.aiRequest.count()).toBe(0);

    const completed = await seedReading(db, userId, { status: "COMPLETED" });
    const f = await callRoute(followUpRoute, {
      method: "POST",
      path: `/api/v1/readings/${completed.id}/follow-up`,
      sid,
      params: { id: completed.id },
      body: { question: "Tôi nên làm gì tuần này?", idempotency_key: "fu-invalid-ai-0001" },
    });
    expect(f.status).toBe(503);
    expect(((await f.json()) as ErrorBody).error.code).toBe("AI_NOT_CONFIGURED");
    expect(await db.conversationMessage.count({ where: { readingId: completed.id } })).toBe(0);
    expect(await db.aiRequest.count()).toBe(0);
  });
});
