// Implements: FR-DECK-008, FR-DECK-006, FR-DECK-009, FR-DECK-010, FR-DECK-014
import { describe, expect, it } from "vitest";
import { coreFor, createCatalog, DeckUnavailableError, requireComplete, topicMeaningFor } from "@/modules/tarot/catalog";
import { matchesCardQuery, normalizeSearch } from "@/modules/tarot/search";
import { fixtureCards, fixtureCore, fixtureTopics, fixtureVi } from "@/tests/helpers/deck-fixture";

describe("catalog", () => {
  it("builds a complete catalog of 78 cards with Vietnamese names", () => {
    const raw = fixtureCards();
    const catalog = createCatalog(raw, fixtureVi(raw));
    expect(catalog.isComplete).toBe(true);
    expect(catalog.cards).toHaveLength(78);
    expect(catalog.contentVersion).toBe("2026.12.23-1");
    const fool = catalog.bySlug.get("the-fool")!;
    expect(fool.nameVi).toBe("Chàng Khờ");
    expect(fool.meaning.upright).toContain("upright");
    expect(fool.meaningVi?.reversed).toBe("Nghĩa ngược.");
    expect(fool.reviewStatus).toBe("draft");
    expect(catalog.byId.get("cups_10")?.suit).toBe("cups");
  });

  it("falls back to the English name when the Vietnamese layer is missing", () => {
    const catalog = createCatalog(fixtureCards(), undefined);
    expect(catalog.bySlug.get("the-fool")!.nameVi).toBe("The Fool");
    expect(catalog.bySlug.get("the-fool")!.meaningVi).toBeNull();
  });

  it("is incomplete with 77 cards and requireComplete throws DeckUnavailableError", () => {
    const catalog = createCatalog(fixtureCards().slice(1), undefined);
    expect(catalog.isComplete).toBe(false);
    expect(() => requireComplete(catalog)).toThrow(DeckUnavailableError);
  });

  it("is incomplete when a card has an empty meaning", () => {
    const raw = fixtureCards();
    (raw[5].meaning as { upright: string }).upright = "  ";
    expect(createCatalog(raw, undefined).isComplete).toBe(false);
  });

  it("is incomplete when slugs are duplicated", () => {
    const raw = fixtureCards();
    raw[1].slug = raw[0].slug;
    expect(createCatalog(raw, undefined).isComplete).toBe(false);
  });

  it("is incomplete when the dataset is not an array", () => {
    expect(createCatalog({ nope: true } as unknown, undefined).isComplete).toBe(false);
  });
});

describe("catalog topic layer (FR-DECK-009)", () => {
  it("attaches topic meanings from an llm-reviewed layer that matches the deck version", () => {
    const raw = fixtureCards();
    const catalog = createCatalog(raw, fixtureVi(raw), { topics: fixtureTopics(raw) });
    const fool = catalog.bySlug.get("the-fool")!;
    expect(catalog.topicContentVersion).toBe("2026.12.23-1");
    expect(fool.topicMeanings?.love.upright).toBe("The Fool love xuôi.");
    expect(fool.topicMeanings?.love.reversed).toBeNull();
  });

  it("looks up one passage by topic and orientation; general and null passages give null", () => {
    const raw = fixtureCards();
    const fool = createCatalog(raw, undefined, { topics: fixtureTopics(raw) }).bySlug.get("the-fool")!;
    expect(topicMeaningFor(fool, "career", "upright")).toBe("The Fool career xuôi.");
    expect(topicMeaningFor(fool, "love", "reversed")).toBeNull();
    expect(topicMeaningFor(fool, "general", "upright")).toBeNull();
  });

  it("accepts an owner-approved layer", () => {
    const raw = fixtureCards();
    const catalog = createCatalog(raw, undefined, { topics: fixtureTopics(raw, { reviewStatus: "approved" }) });
    expect(catalog.bySlug.get("death")!.topicMeanings?.family.upright).toBe("Death family xuôi.");
  });

  it("ignores a draft, version-mismatched or malformed layer without making the deck incomplete", () => {
    const raw = fixtureCards();
    for (const topics of [fixtureTopics(raw, { reviewStatus: "draft" }), fixtureTopics(raw, { deckContentVersion: "2020.01.01-1" }), { cards: 5 }]) {
      const catalog = createCatalog(raw, undefined, { topics });
      expect(catalog.isComplete).toBe(true);
      expect(catalog.topicContentVersion).toBeNull();
      expect(catalog.bySlug.get("the-fool")!.topicMeanings).toBeNull();
      expect(catalog.problems.some((p) => p.startsWith("topics layer"))).toBe(true);
    }
  });
});

describe("catalog core layer (FR-DECK-014)", () => {
  it("attaches modern keywords, meanings and imagery from an llm-reviewed layer", () => {
    const raw = fixtureCards();
    const catalog = createCatalog(raw, fixtureVi(raw), { core: fixtureCore(raw) });
    const star = catalog.bySlug.get("the-star")!;
    expect(catalog.coreContentVersion).toBe("2026.12.23-1");
    expect(star.core?.imagery).toBe("The Star hình ảnh.");
    expect(coreFor(star, "reversed")).toEqual({ keywords: ["The Star hiện đại ngược"], meaning: "The Star nghĩa hiện đại ngược." });
    expect(star.meaning.upright).toBe("The Star upright meaning.");
  });

  it("gives no core pair for an orientation whose fields failed review", () => {
    const raw = fixtureCards();
    const fool = createCatalog(raw, undefined, { core: fixtureCore(raw) }).bySlug.get("the-fool")!;
    expect(coreFor(fool, "upright")?.meaning).toBe("The Fool nghĩa hiện đại xuôi.");
    expect(coreFor(fool, "reversed")).toBeNull();
  });

  it("ignores a draft, version-mismatched or malformed layer without making the deck incomplete", () => {
    const raw = fixtureCards();
    for (const core of [fixtureCore(raw, { reviewStatus: "draft" }), fixtureCore(raw, { deckContentVersion: "2020.01.01-1" }), { cards: [] }]) {
      const catalog = createCatalog(raw, undefined, { core });
      expect(catalog.isComplete).toBe(true);
      expect(catalog.coreContentVersion).toBeNull();
      expect(catalog.bySlug.get("the-fool")!.core).toBeNull();
      expect(catalog.problems.some((p) => p.startsWith("core layer"))).toBe(true);
    }
  });

  it("has no optional layers when they are absent", () => {
    const raw = fixtureCards();
    const catalog = createCatalog(raw, undefined);
    expect(catalog.bySlug.get("the-fool")!.core).toBeNull();
    expect(catalog.bySlug.get("the-fool")!.topicMeanings).toBeNull();
    expect(catalog.problems).toEqual([]);
  });
});

describe("search", () => {
  it("strips Vietnamese diacritics including đ", () => {
    expect(normalizeSearch("Chàng Khờ")).toBe("chang kho");
    expect(normalizeSearch("Đền Thờ")).toBe("den tho");
  });

  it("matches by Vietnamese or English name without diacritics", () => {
    const catalog = createCatalog(fixtureCards(), fixtureVi(fixtureCards()));
    const fool = catalog.bySlug.get("the-fool")!;
    expect(matchesCardQuery(fool, "kho")).toBe(true);
    expect(matchesCardQuery(fool, "FOOL")).toBe(true);
    expect(matchesCardQuery(fool, "tower")).toBe(false);
    expect(matchesCardQuery(fool, "  ")).toBe(true);
  });
});
