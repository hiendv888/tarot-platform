// Implements: FR-DRAW-008 — nút "Rút lá bài hôm nay": client gọi POST /api/v1/readings/daily (không gửi tham số nào,
// server cố định câu hỏi/chủ đề/spread), 201/200 cùng ReadingDto phẳng, lỗi có mã; nút là <button> client.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DAILY_ENDPOINT, createDailyReading } from "@/components/reading/api-client";
import { errorBody, readingDto, scriptedFetch } from "@/tests/helpers/reading-fixtures";

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => undefined }),
}));

const { DailyCardCta } = await import("@/components/home/daily-card-cta");

const daily = (overrides: Record<string, unknown> = {}) =>
  readingDto({
    spread_type: "one_card",
    topic: "general",
    is_daily: true,
    question: "Thông điệp cho hôm nay của tôi là gì?",
    cards: [readingDto().cards[0]],
    ...overrides,
  });

describe("daily card api client", () => {
  it("POSTs an empty JSON object to /api/v1/readings/daily", async () => {
    const fetch = scriptedFetch({ status: 201, body: daily() });
    const result = await createDailyReading({ fetch });
    expect(DAILY_ENDPOINT).toBe("/api/v1/readings/daily");
    expect(fetch.calls[0].url).toBe(DAILY_ENDPOINT);
    expect(fetch.calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(fetch.calls[0].init.body))).toEqual({});
    expect(result).toMatchObject({ ok: true, status: 201, data: { is_daily: true, spread_type: "one_card" } });
  });

  it("accepts 200 for the reading already drawn today", async () => {
    const result = await createDailyReading({ fetch: scriptedFetch({ status: 200, body: daily({ status: "pending" }) }) });
    expect(result).toMatchObject({ ok: true, status: 200 });
  });

  it("fails closed when the body is not a daily reading", async () => {
    const result = await createDailyReading({ fetch: scriptedFetch({ status: 201, body: daily({ is_daily: false }) }) });
    expect(result).toMatchObject({ ok: false, code: "INVALID_RESPONSE" });
  });

  it.each([
    [429, "RATE_LIMITED"],
    [503, "DECK_UNAVAILABLE"],
    [503, "SERVICE_UNAVAILABLE"],
  ])("keeps the error code on %i %s", async (status, code) => {
    const result = await createDailyReading({ fetch: scriptedFetch({ status, body: errorBody(code) }) });
    expect(result).toMatchObject({ ok: false, status, code });
  });
});

describe("daily card button", () => {
  it("renders a native button (not a link) labelled 'Rút lá bài hôm nay'", () => {
    const html = renderToStaticMarkup(<DailyCardCta />);
    expect(html).toMatch(/<button[^>]*type="button"[^>]*data-testid="daily-card-button"[^>]*>Rút lá bài hôm nay<\/button>/);
    expect(html).not.toContain("<a");
  });
});
