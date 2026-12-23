// Implements: FR-HIST-007, FR-HIST-009, FR-SEC-005 — client lịch sử: GET /readings (trang + cursor), DELETE một reading,
// DELETE /users/me. Fetch giả, không gọi mạng thật.
import { describe, expect, it } from "vitest";
import { deleteMyData, deleteReading, listReadings, parseReadingListPage } from "@/components/reading/api-client";
import { READING_ID, errorBody, listItemDto, scriptedFetch } from "@/tests/helpers/reading-fixtures";

const listItem = listItemDto;

describe("history api client: list", () => {
  it("GETs /api/v1/readings with the query and parses items + next_cursor", async () => {
    const fetch = scriptedFetch({ status: 200, body: { readings: [listItem()], next_cursor: "c1" } });
    const result = await listReadings({ topic: "career", order: "asc", cursor: "c0" }, { fetch });
    expect(fetch.calls[0].url).toBe("/api/v1/readings?limit=20&order=asc&topic=career&cursor=c0");
    expect(fetch.calls[0].init.method).toBe("GET");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.next_cursor).toBe("c1");
    expect(result.data.readings[0]).toMatchObject({ id: READING_ID, status: "pending", topic: "career" });
    expect(result.data.readings[0].cards[1]).toMatchObject({ orientation: "reversed", thumb: "/tarot/cards/thumbs/death.webp" });
  });

  it("accepts an empty page", () => {
    expect(parseReadingListPage({ readings: [], next_cursor: null })).toEqual({ readings: [], next_cursor: null });
  });

  it.each([
    ["a missing readings array", { next_cursor: null }],
    ["a bad status", { readings: [listItem({ status: "nope" })], next_cursor: null }],
    ["an external thumbnail", { readings: [{ ...listItem(), cards: [{ ...listItem().cards[0], thumb: "https://x.example/a.webp" }] }], next_cursor: null }],
    ["a non-string cursor", { readings: [], next_cursor: 5 }],
  ])("fails closed on %s", (_label, body) => {
    expect(parseReadingListPage(body)).toBeNull();
  });
});

describe("history api client: delete", () => {
  it("DELETEs one reading and accepts 204 with an empty body", async () => {
    const fetch = scriptedFetch({ status: 204 });
    const result = await deleteReading(READING_ID, { fetch });
    expect(fetch.calls[0].url).toBe(`/api/v1/readings/${READING_ID}`);
    expect(fetch.calls[0].init.method).toBe("DELETE");
    expect(fetch.calls[0].init.body).toBeUndefined();
    expect(result).toMatchObject({ ok: true, status: 204 });
  });

  it("reports 404 so the UI can drop an already-deleted item", async () => {
    const result = await deleteReading(READING_ID, { fetch: scriptedFetch({ status: 404, body: errorBody("NOT_FOUND") }) });
    expect(result).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });

  it("DELETEs /api/v1/users/me to erase all data", async () => {
    const fetch = scriptedFetch({ status: 204 });
    const result = await deleteMyData({ fetch });
    expect(fetch.calls[0].url).toBe("/api/v1/users/me");
    expect(fetch.calls[0].init.method).toBe("DELETE");
    expect(result).toMatchObject({ ok: true, status: 204 });
  });
});
