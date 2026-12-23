// Implements: FR-UI-007, FR-UI-008, FR-UI-010, FR-HIST-007 — dữ liệu mẫu (ReadingDto phẳng, interpretation,
// message) cho unit test giao diện kết quả/lịch sử/hỏi tiếp, cùng một fetch giả ghi lại lời gọi.
import type { FetchLike } from "@/components/reading/api-client";

export const READING_ID = "0b6a3f9e-2f4c-4f7e-9a51-3c1d2e4f5a6b";

const SLUGS = ["the-fool", "death", "the-sun"] as const;
const NAMES = [
  ["The Fool", "Chàng Khờ"],
  ["Death", "Cái Chết"],
  ["The Sun", "Mặt Trời"],
] as const;
const POSITIONS = [
  ["past", "Quá khứ"],
  ["present", "Hiện tại"],
  ["future", "Tương lai"],
] as const;

export function apiCard(displayOrder: number, overrides: Record<string, unknown> = {}) {
  const slug = SLUGS[displayOrder];
  return {
    card_id: `major_0${displayOrder}`,
    slug,
    name_en: NAMES[displayOrder][0],
    name_vi: NAMES[displayOrder][1],
    position: POSITIONS[displayOrder][0],
    position_label: POSITIONS[displayOrder][1],
    orientation: displayOrder === 1 ? "reversed" : "upright",
    image: `/tarot/cards/${slug}.webp`,
    thumb: `/tarot/cards/thumbs/${slug}.webp`,
    display_order: displayOrder,
    keywords: [`kw-en-${displayOrder}`],
    meaning: `Deck meaning EN ${displayOrder}.`,
    keywords_vi: [`tu-khoa-${displayOrder}`],
    meaning_vi: `Ý nghĩa bộ bài ${displayOrder}.`,
    ...overrides,
  };
}

export function interpretationFixture(overrides: Record<string, unknown> = {}) {
  return {
    summary: "Tóm tắt luận giải.",
    cards_analysis: [
      { card_name: "The Sun", position: "future", orientation: "upright", interpretation: "Phân tích lá Mặt Trời." },
      { card_name: "The Fool", position: "past", orientation: "upright", interpretation: "Phân tích lá Chàng Khờ." },
      { card_name: "Death", position: "present", orientation: "reversed", interpretation: "Phân tích lá Cái Chết." },
    ],
    overall_interpretation: "Luận giải tổng thể.",
    positive_aspects: ["Cơ hội một", "Cơ hội hai"],
    challenges: ["Thách thức một"],
    advice: "Lời khuyên cụ thể.",
    reflection_questions: ["Câu hỏi suy ngẫm một?", "Câu hỏi suy ngẫm hai?"],
    ...overrides,
  };
}

/** ReadingDto phẳng đúng như GET /api/v1/readings/{id} trả về. */
export function readingDto(overrides: Record<string, unknown> = {}) {
  return {
    id: READING_ID,
    status: "pending",
    topic: "career",
    spread_type: "three_cards",
    question: "Công việc tháng này của tôi sẽ ra sao?",
    context: null,
    feedback: null,
    is_daily: false,
    created_at: "2026-12-23T08:00:00.000Z",
    cards: [apiCard(0), apiCard(1), apiCard(2)],
    interpretation: null,
    failure_count: 0,
    ...overrides,
  };
}

/** Phần tử của GET /api/v1/readings: lá không có ảnh lớn/ý nghĩa, không có interpretation. */
export function listItemDto(overrides: Record<string, unknown> = {}) {
  const r = readingDto(overrides);
  return {
    id: r.id,
    status: r.status,
    topic: r.topic,
    spread_type: r.spread_type,
    question: r.question,
    is_daily: r.is_daily,
    created_at: r.created_at,
    cards: [0, 1, 2].map((k) => {
      const c = apiCard(k);
      return {
        card_id: c.card_id,
        slug: c.slug,
        name_en: c.name_en,
        name_vi: c.name_vi,
        position: c.position,
        position_label: c.position_label,
        orientation: c.orientation,
        thumb: c.thumb,
        display_order: c.display_order,
      };
    }),
  };
}

export function completedReadingDto(overrides: Record<string, unknown> = {}) {
  return readingDto({ status: "completed", interpretation: interpretationFixture(), ...overrides });
}

export type FakeCall = { url: string; init: RequestInit };
export type FakeReply = { status: number; body?: unknown; headers?: Record<string, string> };

/** fetch giả trả lần lượt các reply (reply cuối lặp lại), ghi lại mọi lời gọi. */
export function scriptedFetch(...replies: FakeReply[]): FetchLike & { calls: FakeCall[] } {
  const calls: FakeCall[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    const reply = replies[Math.min(calls.length, replies.length - 1)];
    calls.push({ url, init });
    const text = reply.body === undefined ? "" : typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body);
    return new Response(reply.status === 204 ? null : text, {
      status: reply.status,
      headers: { "content-type": "application/json", ...(reply.headers ?? {}) },
    });
  }) as FetchLike & { calls: FakeCall[] };
  fn.calls = calls;
  return fn;
}

export function errorBody(code: string, details?: Record<string, unknown>) {
  return { error: { code, message: "…", ...(details ? { details } : {}) } };
}
