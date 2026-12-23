// Implements: FR-UI-007, FR-UI-008, FR-HIST-008, FR-READ-021, FR-UI-012 — client cho trang kết quả: GET /readings/{id} (ReadingDto phẳng),
// POST /readings/{id}/interpret (200 completed, 202 interpreting, lỗi có mã). Fetch giả, không gọi mạng/LLM thật.
import { describe, expect, it } from "vitest";
import { INTERPRET_MAX_DURATION_S } from "@/lib/config";
import {
  INTERPRET_TIMEOUT_MS,
  getReading,
  interpretReading,
  parseInterpretation,
  parseReadingDetail,
} from "@/components/reading/api-client";
import {
  READING_ID,
  completedReadingDto,
  errorBody,
  interpretationFixture,
  readingDto,
  scriptedFetch,
} from "@/tests/helpers/ui-fixtures";

describe("result api client: GET reading", () => {
  it("GETs the flat ReadingDto same-origin and types status + interpretation", async () => {
    const fetch = scriptedFetch({ status: 200, body: completedReadingDto() });
    const result = await getReading(READING_ID, { fetch });
    expect(fetch.calls).toHaveLength(1);
    expect(fetch.calls[0].url).toBe(`/api/v1/readings/${READING_ID}`);
    expect(fetch.calls[0].init.method).toBe("GET");
    expect(fetch.calls[0].init.credentials).toBe("same-origin");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.status).toBe("completed");
    expect(result.data.interpretation?.summary).toBe("Tóm tắt luận giải.");
    expect(result.data.cards.map((c) => c.display_order)).toEqual([0, 1, 2]);
  });

  // FR-READ-020 / FR-UI-012: bối cảnh người dùng nhập được đọc để hiển thị lại ở trang kết quả và lịch sử.
  it("reads the user's context, or null when absent or blank", () => {
    expect(parseReadingDetail(readingDto({ context: "Tôi vừa đổi nhóm." }))?.context).toBe("Tôi vừa đổi nhóm.");
    expect(parseReadingDetail(readingDto({ context: null }))?.context).toBeNull();
    expect(parseReadingDetail(readingDto({ context: "   " }))?.context).toBeNull();
    expect(parseReadingDetail(readingDto({ context: 42 }))?.context).toBeNull();
    const { context: _omitted, ...withoutContext } = readingDto();
    void _omitted;
    expect(parseReadingDetail(withoutContext)?.context).toBeNull();
  });

  it("keeps interpretation null for a pending reading", () => {
    const parsed = parseReadingDetail(readingDto());
    expect(parsed).not.toBeNull();
    expect(parsed?.status).toBe("pending");
    expect(parsed?.interpretation).toBeNull();
  });

  it.each([
    ["an unknown status", readingDto({ status: "done" })],
    ["a completed reading without interpretation", readingDto({ status: "completed", interpretation: null })],
    ["a completed reading with a malformed interpretation", readingDto({ status: "completed", interpretation: { summary: 1 } })],
    ["a wrapped body", { reading: readingDto() }],
  ])("fails closed on %s", (_label, body) => {
    expect(parseReadingDetail(body)).toBeNull();
  });

  it("maps 404 to NOT_FOUND", async () => {
    const result = await getReading(READING_ID, { fetch: scriptedFetch({ status: 404, body: errorBody("NOT_FOUND") }) });
    expect(result).toMatchObject({ ok: false, code: "NOT_FOUND", status: 404 });
  });
});

describe("result api client: interpretation parser", () => {
  it("accepts the documented v3 shape (no disclaimer)", () => {
    const parsed = parseInterpretation(interpretationFixture());
    expect(parsed).toMatchObject({
      summary: "Tóm tắt luận giải.",
      advice: "Lời khuyên cụ thể.",
      positive_aspects: ["Cơ hội một", "Cơ hội hai"],
    });
    expect(parsed).not.toHaveProperty("disclaimer");
  });

  // FR-READ-021: reading v2 đã lưu (có disclaimer do AI sinh) vẫn đọc được; disclaimer AI bị bỏ qua, không hiển thị.
  it("accepts a stored v2 interpretation and drops its AI disclaimer", () => {
    const parsed = parseInterpretation(interpretationFixture({ disclaimer: "Kết quả chỉ mang tính tham khảo." }));
    expect(parsed).not.toBeNull();
    expect(parsed).not.toHaveProperty("disclaimer");
    expect(parsed?.reflection_questions).toEqual(["Câu hỏi suy ngẫm một?", "Câu hỏi suy ngẫm hai?"]);
    expect(parseReadingDetail(completedReadingDto({ interpretation: interpretationFixture({ disclaimer: "" }) }))?.status).toBe("completed");
  });

  it.each([
    ["a non-object", "text"],
    ["a missing summary", interpretationFixture({ summary: undefined })],
    ["a non-array challenges", interpretationFixture({ challenges: "x" })],
    ["a non-string advice", interpretationFixture({ advice: 3 })],
    ["a bad card orientation", interpretationFixture({ cards_analysis: [{ card_name: "x", position: "past", orientation: "up", interpretation: "y" }] })],
  ])("rejects %s", (_label, value) => {
    expect(parseInterpretation(value)).toBeNull();
  });
});

describe("result api client: POST interpret", () => {
  it("POSTs only the idempotency key and returns the completed interpretation (200)", async () => {
    const fetch = scriptedFetch({
      status: 200,
      body: { reading_id: READING_ID, status: "completed", interpretation: interpretationFixture(), usage: { input_tokens: 1 } },
    });
    const result = await interpretReading(READING_ID, `interpret:${READING_ID}:1`, { fetch });
    expect(fetch.calls[0].url).toBe(`/api/v1/readings/${READING_ID}/interpret`);
    expect(fetch.calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(fetch.calls[0].init.body))).toEqual({ idempotency_key: `interpret:${READING_ID}:1` });
    expect(result).toMatchObject({ ok: true, status: 200, data: { kind: "completed" } });
    if (result.ok && result.data.kind === "completed") {
      expect(result.data.interpretation.overall_interpretation).toBe("Luận giải tổng thể.");
    }
  });

  it("returns interpreting on 202", async () => {
    const fetch = scriptedFetch({ status: 202, body: { reading_id: READING_ID, status: "interpreting" } });
    const result = await interpretReading(READING_ID, "interpret:x:1", { fetch });
    expect(result).toMatchObject({ ok: true, status: 202, data: { kind: "interpreting" } });
  });

  it("fails closed when a 200 has no usable interpretation", async () => {
    const fetch = scriptedFetch({ status: 200, body: { reading_id: READING_ID, status: "completed", interpretation: null } });
    const result = await interpretReading(READING_ID, "interpret:x:1", { fetch });
    expect(result).toMatchObject({ ok: false, code: "INVALID_RESPONSE" });
  });

  it("fails closed when the response belongs to another reading", async () => {
    const fetch = scriptedFetch({
      status: 200,
      body: { reading_id: "other", status: "completed", interpretation: interpretationFixture() },
    });
    const result = await interpretReading(READING_ID, "interpret:x:1", { fetch });
    expect(result).toMatchObject({ ok: false, code: "INVALID_RESPONSE" });
  });

  it.each([
    [422, "CRISIS_DETECTED"],
    [409, "RETRY_LIMIT_REACHED"],
    [429, "AI_QUOTA_EXCEEDED"],
    [429, "RATE_LIMITED"],
    [503, "AI_NOT_CONFIGURED"],
    [504, "AI_TIMEOUT"],
    [502, "AI_UNAVAILABLE"],
    [502, "INVALID_OUTPUT"],
    [404, "NOT_FOUND"],
  ])("keeps the server error code on %i %s", async (status, code) => {
    const result = await interpretReading(READING_ID, "interpret:x:1", { fetch: scriptedFetch({ status, body: errorBody(code) }) });
    expect(result).toMatchObject({ ok: false, status, code });
  });

  it("waits longer than the interpret route may run (every attempt + backoff fits its maxDuration)", () => {
    expect(INTERPRET_TIMEOUT_MS).toBeGreaterThan(INTERPRET_MAX_DURATION_S * 1000);
  });
});
