// Implements: FR-DECK-008, FR-DECK-012, FR-DECK-009, FR-DECK-014
import { describe, expect, it } from "vitest";
import { getCatalog } from "@/modules/tarot";
import { GET as listCards } from "@/app/api/v1/tarot/cards/route";
import { GET as getCard } from "@/app/api/v1/tarot/cards/[slug]/route";

describe("bundled dataset", () => {
  it("is a complete 78-card catalog grounded in Waite's text", () => {
    const catalog = getCatalog();
    expect(catalog.isComplete).toBe(true);
    expect(catalog.problems).toEqual([]);
    const fool = catalog.bySlug.get("the-fool")!;
    expect(fool.meaning.upright).toContain("Folly");
    expect(fool.meaning.reversed).toContain("Negligence");
    expect(fool.nameVi).toBe("Chàng Khờ");
    expect(catalog.bySlug.get("ten-of-cups")).toMatchObject({ suit: "cups", number: 10 });
  });
});

describe("GET /api/v1/tarot/cards", () => {
  it("lists 78 summarized cards without meanings", async () => {
    const res = await listCards(new Request("http://x/api/v1/tarot/cards"), { params: Promise.resolve({}) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.cards).toHaveLength(78);
    expect(body.cards[0]).toMatchObject({ id: "major_00", slug: "the-fool", name_vi: "Chàng Khờ" });
    expect(body.cards[0].meaning).toBeUndefined();
    expect(body.content_version).toBeTruthy();
  });

  it("returns one card in detail and 404 for an unknown slug", async () => {
    const ok = await getCard(new Request("http://x/api/v1/tarot/cards/the-fool"), { params: Promise.resolve({ slug: "the-fool" }) });
    expect(ok.status).toBe(200);
    expect((await ok.json()).card.meaning.upright).toContain("Folly");
    const missing = await getCard(new Request("http://x/api/v1/tarot/cards/nope"), { params: Promise.resolve({ slug: "nope" }) });
    expect(missing.status).toBe(404);
    expect((await missing.json()).error.code).toBe("NOT_FOUND");
  });
});

describe("bundled LLM-authored layers (FR-DECK-009, FR-DECK-014)", () => {
  it("loads the real core and topics layers instead of silently skipping them", () => {
    const catalog = getCatalog();
    expect(catalog.problems.filter((p) => p.startsWith("core layer") || p.startsWith("topics layer"))).toEqual([]);
    expect(catalog.coreContentVersion).toBe("2026.12.23-1");
    expect(catalog.topicContentVersion).toBe("2026.12.23-1");
    const fool = catalog.bySlug.get("the-fool")!;
    expect(fool.core?.keywords.upright).toContain("khởi đầu mới");
    expect(fool.core?.imagery).toBeTruthy();
    expect(fool.topicMeanings?.love.upright).toBeTruthy();
  });
});
