// Implements: FR-HIST-001, FR-HIST-002, FR-HIST-005
// Phần thuần của "history api": cursor, nhận diện UUID, schema query, DTO danh sách và message.
import { describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor, isUuid } from "@/modules/history/reading-repository";
import { listReadingsQuerySchema } from "@/modules/history/schemas";
import { toMessageDto, toReadingListItemDto, type ReadingListRecord } from "@/modules/reading/dto";
import { buildSnapshot } from "@/modules/reading/snapshot";
import { createCatalog } from "@/modules/tarot/catalog";
import { fixtureCards, fixtureVi } from "@/tests/helpers/deck-fixture";

const ID = "6f1d1a3e-8a51-4c43-9a9e-1f3c2f6a7b10";

describe("history api cursor", () => {
  it("round-trips created_at + id through an opaque base64url string", () => {
    const at = new Date("2026-12-23T03:04:05.678Z");
    const cursor = encodeCursor(at, ID);
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(cursor).not.toContain(ID);
    expect(decodeCursor(cursor)).toEqual({ createdAt: at, id: ID });
  });

  it("rejects cursors that are not created_at|uuid", () => {
    const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
    for (const bad of ["", "abc", "!!!", b64("2026-12-23T03:04:05.678Z"), b64(`not-a-date|${ID}`), b64("2026-12-23T03:04:05.678Z|abc"), b64(`x|y|z`)]) {
      expect(decodeCursor(bad)).toBeNull();
    }
  });

  it("recognises canonical UUIDs only", () => {
    expect(isUuid(ID)).toBe(true);
    expect(isUuid(ID.toUpperCase())).toBe(true);
    for (const bad of ["abc", "", `${ID}0`, ID.replaceAll("-", ""), `{${ID}}`, "../readings", "1 OR 1=1"]) expect(isUuid(bad)).toBe(false);
  });
});

describe("history api query schema", () => {
  it("defaults to 20 newest-first and coerces limit from the query string", () => {
    expect(listReadingsQuerySchema.parse({})).toEqual({ limit: 20, order: "desc" });
    expect(listReadingsQuerySchema.parse({ limit: "50", topic: "love", order: "asc" })).toEqual({ limit: 50, topic: "love", order: "asc" });
  });

  it("accepts a valid cursor and strips unknown params such as user_id", () => {
    const cursor = encodeCursor(new Date("2026-12-23T03:04:05.678Z"), ID);
    expect(listReadingsQuerySchema.parse({ cursor, user_id: ID })).toEqual({ limit: 20, order: "desc", cursor });
  });

  it("rejects out-of-range limits, unknown topics, bad order and garbage cursors", () => {
    for (const q of [{ limit: "0" }, { limit: "51" }, { limit: "2.5" }, { limit: "x" }, { topic: "health" }, { order: "random" }, { cursor: "garbage" }]) {
      expect(listReadingsQuerySchema.safeParse(q).success).toBe(false);
    }
  });
});

describe("history api dto", () => {
  const cards = fixtureCards();
  const catalog = createCatalog(cards, fixtureVi(cards));
  const snap = (cardId: string, position: "past" | "present" | "future", orientation: "upright" | "reversed") =>
    buildSnapshot(catalog.byId.get(cardId)!, { cardId, position, orientation, displayOrder: 0 }, "three_cards", "general");

  const record: ReadingListRecord = {
    id: ID,
    status: "COMPLETED",
    topic: "career",
    spreadType: "three_cards",
    question: "Đ".repeat(130),
    isDaily: false,
    createdAt: new Date("2026-12-23T03:04:05.678Z"),
    cards: [
      { cardId: "cups_02", position: "present", orientation: "reversed", displayOrder: 1, snapshot: snap("cups_02", "present", "reversed") },
      { cardId: "major_00", position: "past", orientation: "upright", displayOrder: 0, snapshot: snap("major_00", "past", "upright") },
    ],
  };

  it("lists a light item: truncated question, thumbs and names only, no meanings or interpretation", () => {
    const item = toReadingListItemDto(record);
    expect(item).toEqual({
      id: ID,
      status: "completed",
      topic: "career",
      spread_type: "three_cards",
      question: `${"Đ".repeat(119)}…`,
      is_daily: false,
      created_at: "2026-12-23T03:04:05.678Z",
      cards: [
        {
          card_id: "major_00",
          slug: "the-fool",
          name_en: "The Fool",
          name_vi: "Chàng Khờ",
          position: "past",
          position_label: "Quá khứ",
          orientation: "upright",
          thumb: "/tarot/cards/thumbs/the-fool.webp",
          display_order: 0,
        },
        {
          card_id: "cups_02",
          slug: "two-of-cups",
          name_en: "Two of Cups",
          name_vi: "VI Two of Cups",
          position: "present",
          position_label: "Hiện tại",
          orientation: "reversed",
          thumb: "/tarot/cards/thumbs/two-of-cups.webp",
          display_order: 1,
        },
      ],
    });
    expect(Array.from(item.question)).toHaveLength(120);
  });

  it("keeps short questions intact and counts characters by code point", () => {
    expect(toReadingListItemDto({ ...record, question: "Hôm nay?" }).question).toBe("Hôm nay?");
    expect(toReadingListItemDto({ ...record, question: "a".repeat(120) }).question).toBe("a".repeat(120));
    const emoji = "🌙".repeat(121);
    const cut = toReadingListItemDto({ ...record, question: emoji }).question;
    expect(cut).toBe(`${"🌙".repeat(119)}…`);
  });

  it("maps a conversation message without exposing user or reading ids", () => {
    expect(
      toMessageDto({ id: ID, role: "assistant", content: "Lời khuyên", createdAt: new Date("2026-12-23T03:04:05.678Z") }),
    ).toEqual({ id: ID, role: "assistant", content: "Lời khuyên", created_at: "2026-12-23T03:04:05.678Z" });
  });
});
