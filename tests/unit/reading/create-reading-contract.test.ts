// Implements: FR-DRAW-003, FR-DRAW-004, FR-DRAW-005, FR-HIST-003, FR-DECK-009, FR-DECK-014, FR-READ-020
// Phần thuần của "create reading": schema request, snapshot lá đã rút, DTO trả ra API.
import { describe, expect, it } from "vitest";
import { toReadingDto, type ReadingRecord } from "@/modules/reading/dto";
import { createReadingSchema } from "@/modules/reading/schemas";
import { buildSnapshot, parseSnapshot } from "@/modules/reading/snapshot";
import { createCatalog } from "@/modules/tarot/catalog";
import { fixtureCards, fixtureCore, fixtureTopics, fixtureVi } from "@/tests/helpers/deck-fixture";

const cards = fixtureCards();
const catalog = createCatalog(cards, fixtureVi(cards));
const fool = catalog.byId.get("major_00")!;

describe("create reading schema", () => {
  const valid = { question: "Tình yêu của tôi sẽ ra sao?", topic: "love", spread_type: "three_cards" };

  it("accepts a valid body and trims the question", () => {
    expect(createReadingSchema.parse({ ...valid, question: "   Hôm nay thế nào?  " })).toEqual({
      question: "Hôm nay thế nào?",
      topic: "love",
      spread_type: "three_cards",
      context: null,
    });
  });

  it("strips card fields and user ids sent by the client (FR-DRAW-003)", () => {
    const parsed = createReadingSchema.parse({
      ...valid,
      cards: ["major_00"],
      card_ids: ["major_00"],
      orientation: "upright",
      user_id: "00000000-0000-4000-8000-000000000000",
      userId: "x",
      seed: 42,
    });
    expect(Object.keys(parsed).sort()).toEqual(["context", "question", "spread_type", "topic"]);
    expect(parsed.context).toBeNull();
  });

  it("accepts an optional context: trimmed, at most 500 characters, blank or missing stored as null (FR-READ-020)", () => {
    const ctx = (context: unknown) => createReadingSchema.safeParse({ ...valid, context });
    expect(ctx("  Tôi và người ấy mới chia tay hai tháng.  ").data?.context).toBe("Tôi và người ấy mới chia tay hai tháng.");
    expect(ctx("a".repeat(500)).data?.context).toBe("a".repeat(500));
    expect(ctx(`  ${"a".repeat(500)}  `).data?.context).toBe("a".repeat(500));
    for (const blank of ["", "   ", "\n\t ", null, undefined]) {
      const r = ctx(blank);
      expect(r.success).toBe(true);
      expect(r.data?.context).toBeNull();
    }
    expect(ctx("a".repeat(501)).success).toBe(false);
    expect(ctx("a".repeat(501)).error?.issues.map((i) => i.path.join("."))).toEqual(["context"]);
    for (const bad of [123, true, ["x"], { text: "x" }]) expect(ctx(bad).success).toBe(false);
  });

  it("bounds the trimmed question to 3..500 characters (FR-DRAW-005)", () => {
    expect(createReadingSchema.safeParse({ ...valid, question: "abc" }).success).toBe(true);
    expect(createReadingSchema.safeParse({ ...valid, question: "a".repeat(500) }).success).toBe(true);
    expect(createReadingSchema.safeParse({ ...valid, question: "  ab  " }).success).toBe(false);
    expect(createReadingSchema.safeParse({ ...valid, question: "a".repeat(501) }).success).toBe(false);
    expect(createReadingSchema.safeParse({ ...valid, question: 123 }).success).toBe(false);
    expect(createReadingSchema.safeParse({ topic: "love", spread_type: "one_card" }).success).toBe(false);
  });

  it("only allows the five topics and the configured spreads (INPUT 2026-12-23: thêm trải bài chuyên sâu)", () => {
    for (const topic of ["love", "career", "finance", "family", "general"]) {
      expect(createReadingSchema.safeParse({ ...valid, topic }).success).toBe(true);
    }
    for (const topic of ["health", "LOVE", "", null]) {
      expect(createReadingSchema.safeParse({ ...valid, topic }).success).toBe(false);
    }
    expect(createReadingSchema.safeParse({ ...valid, spread_type: "one_card" }).success).toBe(true);
    expect(createReadingSchema.safeParse({ ...valid, spread_type: "celtic_cross" }).success).toBe(true);
    expect(createReadingSchema.safeParse({ ...valid, spread_type: "custom" }).success).toBe(false);
  });
});

describe("create reading snapshot", () => {
  it("captures names, image and the meaning of the drawn orientation only", () => {
    const up = buildSnapshot(fool, { cardId: "major_00", position: "past", orientation: "upright", displayOrder: 0 }, "three_cards", "general");
    expect(up).toEqual({
      slug: "the-fool",
      nameEn: "The Fool",
      nameVi: "Chàng Khờ",
      image: "/tarot/cards/the-fool.webp",
      thumb: "/tarot/cards/thumbs/the-fool.webp",
      position: "past",
      positionLabel: "Quá khứ",
      orientation: "upright",
      keywords: ["the-fool up"],
      meaning: "The Fool upright meaning.",
      keywordsVi: ["xuôi"],
      meaningVi: "Nghĩa xuôi.",
      contentVersion: "2026.12.23-1",
      coreKeywords: null,
      coreMeaning: null,
      imagery: null,
      coreContentVersion: null,
      topicMeaning: null,
      topicContentVersion: null,
    });
    const down = buildSnapshot(fool, { cardId: "major_00", position: "message", orientation: "reversed", displayOrder: 0 }, "one_card", "general");
    expect(down.keywords).toEqual(["the-fool down"]);
    expect(down.meaning).toBe("The Fool reversed meaning.");
    expect(down.keywordsVi).toEqual(["ngược"]);
    expect(down.meaningVi).toBe("Nghĩa ngược.");
    expect(down.positionLabel).toBe("Thông điệp");
  });

  it("keeps Vietnamese fields null when the card has no vi layer", () => {
    const bare = createCatalog(cards, undefined).byId.get("major_00")!;
    const s = buildSnapshot(bare, { cardId: "major_00", position: "message", orientation: "upright", displayOrder: 0 }, "one_card", "general");
    expect(s.keywordsVi).toBeNull();
    expect(s.meaningVi).toBeNull();
    expect(s.nameVi).toBe("The Fool");
  });

  it("copies the topic passage of the drawn orientation for the reading topic (FR-DECK-009)", () => {
    const foolT = createCatalog(cards, fixtureVi(cards), { topics: fixtureTopics(cards) }).byId.get("major_00")!;
    const up = buildSnapshot(foolT, { cardId: "major_00", position: "message", orientation: "upright", displayOrder: 0 }, "one_card", "love");
    expect(up.topicMeaning).toBe("The Fool love xuôi.");
    expect(up.topicContentVersion).toBe("2026.12.23-1");
    const down = buildSnapshot(foolT, { cardId: "major_00", position: "message", orientation: "reversed", displayOrder: 0 }, "one_card", "career");
    expect(down.topicMeaning).toBe("The Fool career ngược.");
  });

  it("stores no topic passage for the general topic or a passage that failed review", () => {
    const foolT = createCatalog(cards, undefined, { topics: fixtureTopics(cards) }).byId.get("major_00")!;
    const general = buildSnapshot(foolT, { cardId: "major_00", position: "message", orientation: "upright", displayOrder: 0 }, "one_card", "general");
    expect(general.topicMeaning).toBeNull();
    expect(general.topicContentVersion).toBeNull();
    const failed = buildSnapshot(foolT, { cardId: "major_00", position: "message", orientation: "reversed", displayOrder: 0 }, "one_card", "love");
    expect(failed.topicMeaning).toBeNull();
  });

  it("copies the modern core pair and imagery of the drawn orientation (FR-DECK-014)", () => {
    const withCore = createCatalog(cards, fixtureVi(cards), { core: fixtureCore(cards) });
    const star = buildSnapshot(withCore.byId.get("major_17")!, { cardId: "major_17", position: "message", orientation: "reversed", displayOrder: 0 }, "one_card", "general");
    expect(star).toMatchObject({
      coreKeywords: ["The Star hiện đại ngược"],
      coreMeaning: "The Star nghĩa hiện đại ngược.",
      imagery: "The Star hình ảnh.",
      coreContentVersion: "2026.12.23-1",
      meaning: "The Star reversed meaning.",
    });
  });

  it("keeps the core pair null when that orientation failed review, but still keeps the imagery", () => {
    const foolC = createCatalog(cards, undefined, { core: fixtureCore(cards) }).byId.get("major_00")!;
    const s = buildSnapshot(foolC, { cardId: "major_00", position: "message", orientation: "reversed", displayOrder: 0 }, "one_card", "general");
    expect(s.coreKeywords).toBeNull();
    expect(s.coreMeaning).toBeNull();
    expect(s.imagery).toBe("The Fool hình ảnh.");
  });

  it("still parses snapshots stored before the layer fields existed", () => {
    const s = buildSnapshot(fool, { cardId: "major_00", position: "past", orientation: "upright", displayOrder: 0 }, "three_cards", "general");
    const legacy: Record<string, unknown> = { ...s };
    for (const k of ["coreKeywords", "coreMeaning", "imagery", "coreContentVersion", "topicMeaning", "topicContentVersion"]) delete legacy[k];
    expect(parseSnapshot(JSON.parse(JSON.stringify(legacy)))?.meaning).toBe(s.meaning);
  });

  it("parses a stored snapshot back and rejects malformed JSON", () => {
    const s = buildSnapshot(fool, { cardId: "major_00", position: "past", orientation: "upright", displayOrder: 0 }, "three_cards", "general");
    expect(parseSnapshot(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(parseSnapshot({})).toBeNull();
    expect(parseSnapshot(null)).toBeNull();
    expect(parseSnapshot({ ...s, meaning: "" })).toBeNull();
  });
});

describe("create reading dto", () => {
  const snapshot = (cardId: string, position: "past" | "present" | "future", orientation: "upright" | "reversed") =>
    buildSnapshot(catalog.byId.get(cardId)!, { cardId, position, orientation, displayOrder: 0 }, "three_cards", "general");

  const record: ReadingRecord = {
    id: "6f1d1a3e-8a51-4c43-9a9e-1f3c2f6a7b10",
    status: "PENDING",
    topic: "love",
    spreadType: "three_cards",
    question: "Tình yêu của tôi sẽ ra sao?",
    isDaily: false,
    createdAt: new Date("2026-12-23T03:04:05.678Z"),
    interpretation: null,
    failureCount: 0,
    context: null,
    cards: [
      { cardId: "cups_02", position: "present", orientation: "reversed", displayOrder: 1, snapshot: snapshot("cups_02", "present", "reversed") },
      { cardId: "major_00", position: "past", orientation: "upright", displayOrder: 0, snapshot: snapshot("major_00", "past", "upright") },
    ],
  };

  it("maps a reading to the public snake_case shape with lowercase status and ordered cards", () => {
    const dto = toReadingDto(record);
    expect(dto).toMatchObject({
      id: record.id,
      status: "pending",
      topic: "love",
      spread_type: "three_cards",
      question: "Tình yêu của tôi sẽ ra sao?",
      is_daily: false,
      created_at: "2026-12-23T03:04:05.678Z",
      interpretation: null,
      failure_count: 0,
      context: null,
    });
    expect(dto.cards.map((c) => c.display_order)).toEqual([0, 1]);
    expect(dto.cards[0]).toEqual({
      card_id: "major_00",
      slug: "the-fool",
      name_en: "The Fool",
      name_vi: "Chàng Khờ",
      position: "past",
      position_label: "Quá khứ",
      orientation: "upright",
      image: "/tarot/cards/the-fool.webp",
      thumb: "/tarot/cards/thumbs/the-fool.webp",
      display_order: 0,
      keywords: ["the-fool up"],
      meaning: "The Fool upright meaning.",
      keywords_vi: ["xuôi"],
      meaning_vi: "Nghĩa xuôi.",
    });
    expect(dto.cards[1]).toMatchObject({
      card_id: "cups_02",
      slug: "two-of-cups",
      position: "present",
      orientation: "reversed",
      position_label: "Hiện tại",
      meaning: "Two of Cups reversed meaning.",
    });
  });

  it("maps every status to its lowercase API value and passes the stored interpretation through", () => {
    for (const [status, api] of [
      ["INTERPRETING", "interpreting"],
      ["COMPLETED", "completed"],
      ["FAILED", "failed"],
      ["BLOCKED_SAFETY", "blocked_safety"],
    ] as const) {
      expect(toReadingDto({ ...record, status }).status).toBe(api);
    }
    const interpretation = { summary: "Tóm tắt", advice: "Lời khuyên" };
    expect(toReadingDto({ ...record, status: "COMPLETED", interpretation }).interpretation).toEqual(interpretation);
  });

  it("returns the stored context to the owner as-is (FR-READ-020)", () => {
    const context = "Tôi và người ấy mới chia tay hai tháng.";
    expect(toReadingDto({ ...record, context }).context).toBe(context);
  });

  it("refuses to render a card whose snapshot is missing instead of inventing content", () => {
    expect(() => toReadingDto({ ...record, cards: [{ ...record.cards[0], snapshot: {} }] })).toThrow();
  });
});

describe("reading dto with the core layer (FR-DECK-014)", () => {
  it("shows the modern core meaning on the result page and keeps Waite's text as the English source", () => {
    const withCore = createCatalog(cards, fixtureVi(cards), { core: fixtureCore(cards) });
    const drawn = { cardId: "major_17", position: "message", orientation: "upright" as const, displayOrder: 0 };
    const dto = toReadingDto({
      id: "6f1d1a3e-8a51-4c43-9a9e-1f3c2f6a7b11",
      status: "PENDING",
      topic: "general",
      spreadType: "one_card",
      question: "Hôm nay thế nào?",
      isDaily: false,
      createdAt: new Date("2026-12-23T03:04:05.678Z"),
      interpretation: null,
      failureCount: 0,
      context: null,
      cards: [{ ...drawn, snapshot: buildSnapshot(withCore.byId.get("major_17")!, drawn, "one_card", "general") }],
    });
    expect(dto.cards[0].meaning_vi).toBe("The Star nghĩa hiện đại xuôi.");
    expect(dto.cards[0].keywords_vi).toEqual(["The Star hiện đại xuôi"]);
    expect(dto.cards[0].meaning).toBe("The Star upright meaning.");
    expect(JSON.stringify(dto)).not.toContain("hình ảnh");
  });
});
