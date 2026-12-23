// Implements: FR-DECK-008, FR-DECK-006, FR-DECK-010
import { describe, expect, it } from "vitest";
import { createCatalog, DeckUnavailableError, requireComplete } from "@/modules/tarot/catalog";
import { matchesCardQuery, normalizeSearch } from "@/modules/tarot/search";
import { fixtureCards, fixtureVi } from "@/tests/helpers/deck-fixture";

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
