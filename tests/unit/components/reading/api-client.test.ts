// Implements: FR-UI-005, FR-UI-011, FR-UI-012, FR-READ-020 — client gọi POST /api/v1/readings: chỉ gửi
// {question, topic, spread_type} và `context` khi người dùng có nhập bối cảnh (R1),
// parse 201, ánh xạ lỗi 400/422/429/503/mạng/timeout thành union có kiểu. Không gọi mạng thật: fetch giả.
import { describe, expect, it } from "vitest";
import {
  READINGS_ENDPOINT,
  createReading,
  crisisResourcesFrom,
  isRetryable,
  parseRetryAfter,
  type FetchLike,
} from "@/components/reading/api-client";
import { SUPPORT_RESOURCES } from "@/modules/ai/support-resources";

type Call = { url: string; init: RequestInit };

function fakeFetch(status: number, body: unknown, headers: Record<string, string> = {}): FetchLike & { calls: Call[] } {
  const calls: Call[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const text = typeof body === "string" ? body : JSON.stringify(body);
    return new Response(text, { status, headers: { "content-type": "application/json", ...headers } });
  }) as FetchLike & { calls: Call[] };
  fn.calls = calls;
  return fn;
}

const body = { question: "Công việc tháng này?", topic: "career", spread_type: "three_cards" } as const;

function apiCard(display_order: number, overrides: Record<string, unknown> = {}) {
  const slugs = ["the-fool", "death", "the-sun"];
  const positions = ["past", "present", "future"];
  return {
    card_id: `major_0${display_order}`,
    slug: slugs[display_order],
    name_en: "The Fool",
    name_vi: "Chàng Khờ",
    position: positions[display_order],
    position_label: "Quá khứ",
    orientation: display_order === 1 ? "reversed" : "upright",
    image: `/tarot/cards/${slugs[display_order]}.webp`,
    thumb: `/tarot/cards/thumbs/${slugs[display_order]}.webp`,
    display_order,
    keywords: ["beginnings"],
    meaning: "New beginnings.",
    keywords_vi: ["khởi đầu"],
    meaning_vi: "Khởi đầu mới.",
    ...overrides,
  };
}

function created(overrides: Record<string, unknown> = {}) {
  return {
    id: "rd_01HZXJ8",
    status: "pending",
    topic: "career",
    spread_type: "three_cards",
    question: body.question,
    is_daily: false,
    created_at: "2026-12-23T08:00:00.000Z",
    cards: [apiCard(0), apiCard(1), apiCard(2)],
    interpretation: null,
    failure_count: 0,
    ...overrides,
  };
}

describe("createReading request", () => {
  it("POSTs only question, topic and spread_type as same-origin JSON", async () => {
    const fetch = fakeFetch(201, created());
    // Trường lá bài lọt vào input (vd. từ code gọi sai) không bao giờ được gửi đi.
    const sneaky = { ...body, cards: ["major_00"], orientation: "upright" } as unknown as typeof body;
    await createReading(sneaky, { fetch });
    expect(fetch.calls).toHaveLength(1);
    const [{ url, init }] = fetch.calls;
    expect(url).toBe(READINGS_ENDPOINT);
    expect(READINGS_ENDPOINT).toBe("/api/v1/readings");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("same-origin");
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual(body);
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});

describe("createReading request — bối cảnh (FR-UI-012, FR-READ-020)", () => {
  function sentBody(fetch: { calls: Call[] }): Record<string, unknown> {
    return JSON.parse(String(fetch.calls[0].init.body)) as Record<string, unknown>;
  }

  it("sends the context the user typed, trimmed, next to the three fields", async () => {
    const fetch = fakeFetch(201, created());
    await createReading({ ...body, context: "  Mình vừa đổi nhóm.\n" }, { fetch });
    expect(sentBody(fetch)).toEqual({ ...body, context: "Mình vừa đổi nhóm." });
  });

  it.each([
    ["empty", ""],
    ["whitespace only", "  \n "],
    ["null", null],
    ["absent", undefined],
  ])("omits context when it is %s", async (_label, context) => {
    const fetch = fakeFetch(201, created());
    await createReading({ ...body, context }, { fetch });
    expect(sentBody(fetch)).toEqual(body);
  });

  it("still drops card fields when a context is present (R1)", async () => {
    const fetch = fakeFetch(201, created());
    const sneaky = { ...body, context: "Bối cảnh", cards: ["major_00"], card_ids: ["x"] } as unknown as typeof body;
    await createReading(sneaky, { fetch });
    expect(Object.keys(sentBody(fetch)).sort()).toEqual(["context", "question", "spread_type", "topic"]);
  });

  it("does not send a non-string context", async () => {
    const fetch = fakeFetch(201, created());
    const odd = { ...body, context: { text: "x" } } as unknown as typeof body;
    await createReading(odd, { fetch });
    expect(sentBody(fetch)).toEqual(body);
  });
});

describe("createReading success", () => {
  it("returns the drawn reading with typed cards", async () => {
    const result = await createReading(body, { fetch: fakeFetch(201, created()) });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.reading.id).toBe("rd_01HZXJ8");
    expect(result.reading.spread_type).toBe("three_cards");
    expect(result.reading.cards).toHaveLength(3);
    expect(result.reading.cards[1]).toMatchObject({
      slug: "death",
      orientation: "reversed",
      display_order: 1,
      image: "/tarot/cards/death.webp",
      keywords_vi: ["khởi đầu"],
    });
  });

  it.each([
    ["a card count that does not match the spread", { cards: [apiCard(0), apiCard(1)] }],
    ["an unknown orientation", { cards: [apiCard(0), apiCard(1, { orientation: "sideways" }), apiCard(2)] }],
    ["an image outside /tarot/", { cards: [apiCard(0, { image: "https://evil.example/x.webp" }), apiCard(1), apiCard(2)] }],
    ["a javascript: image", { cards: [apiCard(0, { image: "javascript:alert(1)" }), apiCard(1), apiCard(2)] }],
    ["a path-traversal image", { cards: [apiCard(0, { image: "/tarot/../secret.webp" }), apiCard(1), apiCard(2)] }],
    ["duplicate display_order", { cards: [apiCard(0), apiCard(0), apiCard(2)] }],
    ["a missing id", { id: "" }],
    ["an id that is not URL-safe", { id: "../admin" }],
    ["an unknown spread_type", { spread_type: "five_cards" }],
  ])("fails closed with INVALID_RESPONSE on %s", async (_label, overrides) => {
    const result = await createReading(body, { fetch: fakeFetch(201, created(overrides)) });
    expect(result).toMatchObject({ ok: false, code: "INVALID_RESPONSE", status: 201 });
  });

  it("fails closed when the 201 body is not JSON", async () => {
    const result = await createReading(body, { fetch: fakeFetch(201, "<html>oops</html>") });
    expect(result).toMatchObject({ ok: false, code: "INVALID_RESPONSE" });
  });
});

describe("createReading errors", () => {
  it("maps 400 to VALIDATION_ERROR with the server message", async () => {
    const result = await createReading(body, {
      fetch: fakeFetch(400, { error: { code: "VALIDATION_ERROR", message: "Câu hỏi tối đa 500 ký tự." } }),
    });
    expect(result).toMatchObject({
      ok: false,
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Câu hỏi tối đa 500 ký tự.",
    });
  });

  it("maps 422 CRISIS_DETECTED and keeps the support channels in details", async () => {
    const resources = [{ label: "Cấp cứu", number: "115", href: "tel:115" }];
    const result = await createReading(body, {
      fetch: fakeFetch(422, { error: { code: "CRISIS_DETECTED", message: "…", details: { resources } } }),
    });
    expect(result).toMatchObject({ ok: false, code: "CRISIS_DETECTED", status: 422 });
    if (result.ok) return;
    expect(crisisResourcesFrom(result.details)).toEqual([
      { label: "Cấp cứu", number: "115", href: "tel:115", description: SUPPORT_RESOURCES[0].description },
    ]);
  });

  it("maps 429 to RATE_LIMITED with Retry-After seconds, even without a JSON body", async () => {
    const withHeader = await createReading(body, {
      fetch: fakeFetch(429, { error: { code: "RATE_LIMITED", message: "…" } }, { "retry-after": "120" }),
    });
    expect(withHeader).toMatchObject({ ok: false, code: "RATE_LIMITED", status: 429, retryAfterSec: 120 });

    const bare = await createReading(body, { fetch: fakeFetch(429, "") });
    expect(bare).toMatchObject({ ok: false, code: "RATE_LIMITED", retryAfterSec: null });
  });

  it("maps 503 DECK_UNAVAILABLE and other server errors to retryable failures", async () => {
    const deck = await createReading(body, {
      fetch: fakeFetch(503, { error: { code: "DECK_UNAVAILABLE", message: "…" } }),
    });
    expect(deck).toMatchObject({ ok: false, code: "DECK_UNAVAILABLE", status: 503 });
    expect(!deck.ok && isRetryable(deck)).toBe(true);

    const html = await createReading(body, { fetch: fakeFetch(500, "<html>Internal</html>") });
    expect(html).toMatchObject({ ok: false, code: "HTTP_ERROR", status: 500 });
    expect(!html.ok && isRetryable(html)).toBe(true);
  });

  it("maps a rejected fetch to NETWORK_ERROR (status 0)", async () => {
    const fetch: FetchLike = async () => {
      throw new TypeError("Failed to fetch");
    };
    const result = await createReading(body, { fetch });
    expect(result).toMatchObject({ ok: false, code: "NETWORK_ERROR", status: 0 });
  });

  it("aborts after the explicit timeout and maps it to TIMEOUT", async () => {
    const fetch: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    const result = await createReading(body, { fetch, timeoutMs: 5 });
    expect(result).toMatchObject({ ok: false, code: "TIMEOUT", status: 0 });
  });

  it("never retries a crisis or an invalid question", () => {
    const base = { ok: false as const, message: "", status: 0, details: null, retryAfterSec: null };
    expect(isRetryable({ ...base, code: "CRISIS_DETECTED", status: 422 })).toBe(false);
    expect(isRetryable({ ...base, code: "VALIDATION_ERROR", status: 400 })).toBe(false);
    expect(isRetryable({ ...base, code: "NETWORK_ERROR" })).toBe(true);
    expect(isRetryable({ ...base, code: "RATE_LIMITED", status: 429 })).toBe(true);
  });
});

describe("crisis support channels", () => {
  it("falls back to the built-in channels (115, 113, 111) when the server sends none or invalid ones", () => {
    const numbers = (list: { number: string }[]) => list.map((r) => r.number);
    expect(numbers(crisisResourcesFrom(undefined))).toEqual(["115", "113", "111"]);
    expect(numbers(crisisResourcesFrom({ resources: [] }))).toEqual(["115", "113", "111"]);
    expect(
      numbers(crisisResourcesFrom({ resources: [{ label: "X", number: "115", href: "javascript:alert(1)" }] })),
    ).toEqual(["115", "113", "111"]);
    expect(numbers(crisisResourcesFrom({ resources: [{ label: "X", number: "115", href: "tel:999" }] }))).toEqual([
      "115",
      "113",
      "111",
    ]);
  });

  it("only produces tel: links", () => {
    for (const r of crisisResourcesFrom(null)) expect(r.href).toBe(`tel:${r.number}`);
  });
});

describe("Retry-After", () => {
  it("accepts delta-seconds and HTTP dates, rejects garbage", () => {
    const now = Date.parse("2026-12-23T08:00:00Z");
    expect(parseRetryAfter("90", now)).toBe(90);
    expect(parseRetryAfter("Wed, 23 Dec 2026 08:02:00 GMT", now)).toBe(120);
    expect(parseRetryAfter("soon", now)).toBeNull();
    expect(parseRetryAfter(null, now)).toBeNull();
    expect(parseRetryAfter("-5", now)).toBeNull();
  });
});
