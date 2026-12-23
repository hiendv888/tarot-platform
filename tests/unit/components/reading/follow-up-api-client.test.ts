// Implements: FR-UI-010, FR-HIST-008 — client hỏi tiếp: GET /readings/{id}/messages, POST /readings/{id}/follow-up
// (200 answered, 202 processing, lỗi có mã). Fetch giả, không gọi mạng/LLM thật.
import { describe, expect, it } from "vitest";
import { FOLLOW_UP_TIMEOUT_MS, askFollowUp, getMessages, parseMessages } from "@/components/reading/api-client";
import { READING_ID, errorBody, scriptedFetch } from "@/tests/helpers/reading-fixtures";

const at = "2026-12-23T08:00:00.000Z";
const body = { question: "Tôi nên làm gì tiếp?", idempotency_key: "3f1c9a2e-8b7d-4c6e-9f5a-1b2c3d4e5f60" };

describe("follow-up api client: messages", () => {
  it("GETs the conversation oldest first", async () => {
    const fetch = scriptedFetch({
      status: 200,
      body: { messages: [{ id: "m1", role: "user", content: "Q", created_at: at }, { id: "m2", role: "assistant", content: "A", created_at: at }] },
    });
    const result = await getMessages(READING_ID, { fetch });
    expect(fetch.calls[0].url).toBe(`/api/v1/readings/${READING_ID}/messages`);
    expect(result).toMatchObject({ ok: true, data: [{ id: "m1", role: "user" }, { id: "m2", role: "assistant" }] });
  });

  it.each([
    ["no messages array", {}],
    ["an unknown role", { messages: [{ id: "m1", role: "system", content: "x", created_at: at }] }],
    ["a non-string content", { messages: [{ id: "m1", role: "user", content: 1, created_at: at }] }],
  ])("fails closed on %s", (_label, json) => {
    expect(parseMessages(json)).toBeNull();
  });
});

describe("follow-up api client: ask", () => {
  it("POSTs exactly {question, idempotency_key} and returns the answer (200)", async () => {
    const fetch = scriptedFetch({
      status: 200,
      body: { reading_id: READING_ID, message: { id: "a1", role: "assistant", content: "Trả lời", created_at: at }, usage: {} },
    });
    const result = await askFollowUp(READING_ID, body, { fetch });
    expect(fetch.calls[0].url).toBe(`/api/v1/readings/${READING_ID}/follow-up`);
    expect(fetch.calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(fetch.calls[0].init.body))).toEqual(body);
    expect(result).toMatchObject({ ok: true, data: { kind: "answered", message: { id: "a1", content: "Trả lời" } } });
  });

  it("returns processing on 202", async () => {
    const result = await askFollowUp(READING_ID, body, { fetch: scriptedFetch({ status: 202, body: { status: "processing" } }) });
    expect(result).toMatchObject({ ok: true, status: 202, data: { kind: "processing" } });
  });

  it("fails closed on a 200 without an assistant message", async () => {
    const result = await askFollowUp(READING_ID, body, {
      fetch: scriptedFetch({ status: 200, body: { reading_id: READING_ID, message: { id: "a1", role: "user", content: "x", created_at: at } } }),
    });
    expect(result).toMatchObject({ ok: false, code: "INVALID_RESPONSE" });
  });

  it.each([
    [409, "FOLLOW_UP_LIMIT_REACHED"],
    [409, "READING_NOT_COMPLETED"],
    [422, "CRISIS_DETECTED"],
    [429, "AI_QUOTA_EXCEEDED"],
    [503, "AI_NOT_CONFIGURED"],
    [504, "AI_TIMEOUT"],
    [502, "AI_UNAVAILABLE"],
  ])("keeps the server code on %i %s", async (status, code) => {
    const result = await askFollowUp(READING_ID, body, { fetch: scriptedFetch({ status, body: errorBody(code) }) });
    expect(result).toMatchObject({ ok: false, status, code });
  });

  it("waits long enough for the server's provider retries", () => {
    expect(FOLLOW_UP_TIMEOUT_MS).toBeGreaterThanOrEqual(90_000);
  });
});
