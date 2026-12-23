// Implements: FR-UI-013, FR-ANA-003 — client đánh giá luận giải: POST /readings/{id}/feedback chỉ gửi {rating}, parse
// {rating} của 200 (sai hình dạng ⇒ INVALID_RESPONSE), giữ mã lỗi server; đọc `feedback` từ ReadingDto. Fetch giả.
import { describe, expect, it } from "vitest";
import { feedbackFromReading, feedbackPath, parseFeedbackResponse, sendFeedback } from "@/components/reading/feedback-client";
import { READING_ID, errorBody, scriptedFetch } from "@/tests/helpers/ui-fixtures";

describe("feedback api client", () => {
  it("POSTs exactly {rating} same-origin as JSON to /api/v1/readings/{id}/feedback and returns the saved rating", async () => {
    const fetch = scriptedFetch({ status: 200, body: { rating: "down" } });
    const result = await sendFeedback(READING_ID, "down", { fetch });
    expect(fetch.calls).toHaveLength(1);
    expect(fetch.calls[0].url).toBe(`/api/v1/readings/${READING_ID}/feedback`);
    expect(fetch.calls[0].init.method).toBe("POST");
    expect(fetch.calls[0].init.credentials).toBe("same-origin");
    expect(JSON.parse(String(fetch.calls[0].init.body))).toEqual({ rating: "down" });
    expect(result).toEqual({ ok: true, status: 200, data: "down" });
  });

  it("encodes the reading id in the path", () => {
    expect(feedbackPath("a/b")).toBe("/api/v1/readings/a%2Fb/feedback");
  });

  it.each([
    ["no body", undefined],
    ["an unknown rating", { rating: "meh" }],
    ["a numeric rating", { rating: 1 }],
  ])("fails closed with INVALID_RESPONSE on a 200 with %s", async (_label, body) => {
    const result = await sendFeedback(READING_ID, "up", { fetch: scriptedFetch({ status: 200, body }) });
    expect(result).toMatchObject({ ok: false, code: "INVALID_RESPONSE" });
  });

  it.each([
    [404, "NOT_FOUND"],
    [409, "READING_NOT_COMPLETED"],
    [429, "RATE_LIMITED"],
    [400, "VALIDATION_ERROR"],
    [500, "INTERNAL_ERROR"],
  ])("keeps the server code on %i %s", async (status, code) => {
    const result = await sendFeedback(READING_ID, "up", { fetch: scriptedFetch({ status, body: errorBody(code) }) });
    expect(result).toMatchObject({ ok: false, status, code });
  });

  it("returns NETWORK_ERROR instead of throwing when fetch fails", async () => {
    const result = await sendFeedback(READING_ID, "up", {
      fetch: async () => {
        throw new TypeError("offline");
      },
    });
    expect(result).toMatchObject({ ok: false, code: "NETWORK_ERROR", status: 0 });
  });

  it("parses only up/down", () => {
    expect(parseFeedbackResponse({ rating: "up" })).toBe("up");
    expect(parseFeedbackResponse({ rating: "down" })).toBe("down");
    for (const bad of [null, {}, { rating: "x" }, [], "up"]) expect(parseFeedbackResponse(bad)).toBeNull();
  });

  it("reads the current feedback from a reading detail dto (missing or invalid ⇒ null)", () => {
    expect(feedbackFromReading({ id: READING_ID, feedback: "up" })).toBe("up");
    expect(feedbackFromReading({ id: READING_ID, feedback: "down" })).toBe("down");
    expect(feedbackFromReading({ id: READING_ID, feedback: null })).toBeNull();
    expect(feedbackFromReading({ id: READING_ID })).toBeNull();
    expect(feedbackFromReading({ feedback: 1 })).toBeNull();
    expect(feedbackFromReading(null)).toBeNull();
  });
});
