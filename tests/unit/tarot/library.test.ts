// Implements: FR-DECK-010 — nhóm 78 lá (Ẩn Chính + 4 bộ), lọc theo tên bỏ dấu, chỉ truyền summary cho client.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildLibraryGroups, filterLibraryGroups, LIBRARY_GROUP_ORDER, toLibraryCard } from "@/lib/tarot/library";
import { getCompleteCatalog } from "@/modules/tarot";

const groups = buildLibraryGroups(getCompleteCatalog().cards);
const slugsOf = (gs: ReturnType<typeof buildLibraryGroups>) => gs.flatMap((g) => g.cards.map((c) => c.slug));

describe("library grouping", () => {
  it("groups the 78 cards as Major Arcana then Wands, Cups, Swords, Pentacles", () => {
    expect(LIBRARY_GROUP_ORDER).toEqual(["major", "wands", "cups", "swords", "pentacles"]);
    expect(groups.map((g) => g.id)).toEqual(["major", "wands", "cups", "swords", "pentacles"]);
    expect(groups.map((g) => g.cards.length)).toEqual([22, 14, 14, 14, 14]);
    expect(new Set(slugsOf(groups)).size).toBe(78);
  });

  it("labels each group in Vietnamese and English", () => {
    expect(groups.map((g) => [g.title, g.titleEn])).toEqual([
      ["Ẩn Chính", "Major Arcana"],
      ["Bộ Gậy", "Wands"],
      ["Bộ Cốc", "Cups"],
      ["Bộ Kiếm", "Swords"],
      ["Bộ Tiền", "Pentacles"],
    ]);
  });

  it("orders cards by number inside a group (The Fool first, Ace before King)", () => {
    expect(groups[0].cards[0].slug).toBe("the-fool");
    expect(groups[0].cards[21].slug).toBe("the-world");
    expect(groups[2].cards[0].slug).toBe("ace-of-cups");
    expect(groups[2].cards[13].slug).toBe("king-of-cups");
  });

  it("keeps input order stable regardless of the catalog order", () => {
    const shuffled = [...getCompleteCatalog().cards].reverse();
    expect(slugsOf(buildLibraryGroups(shuffled))).toEqual(slugsOf(groups));
  });

  it("passes only summary fields to the client (no meanings, descriptions or sources)", () => {
    const fool = getCompleteCatalog().bySlug.get("the-fool")!;
    expect(toLibraryCard(fool)).toEqual({
      slug: "the-fool",
      nameVi: "Chàng Khờ",
      nameEn: "The Fool",
      thumb: "/tarot/cards/thumbs/the-fool.webp",
    });
  });
});

describe("library filter (bỏ dấu)", () => {
  it("'kho' keeps Chàng Khờ (The Fool) — FR-DECK-010 example", () => {
    expect(slugsOf(filterLibraryGroups(groups, "kho"))).toEqual(["the-fool"]);
  });

  it.each(["Khờ", "KHỜ", "chàng khờ", "chang kho", "fool", "  The   Fool "])("'%s' finds The Fool", (q) => {
    expect(slugsOf(filterLibraryGroups(groups, q))).toContain("the-fool");
  });

  it("matches a whole suit by its Vietnamese name without diacritics and drops empty groups", () => {
    const result = filterLibraryGroups(groups, "coc");
    expect(result.map((g) => g.id)).toEqual(["cups"]);
    expect(result[0].cards).toHaveLength(14);
  });

  it("an empty query keeps all 78 cards; an unknown query returns no group", () => {
    expect(slugsOf(filterLibraryGroups(groups, ""))).toHaveLength(78);
    expect(slugsOf(filterLibraryGroups(groups, "   "))).toHaveLength(78);
    expect(filterLibraryGroups(groups, "zzz-khong-co")).toEqual([]);
  });

  it("does not mutate the input groups", () => {
    filterLibraryGroups(groups, "kho");
    expect(slugsOf(groups)).toHaveLength(78);
  });
});

describe("client bundle boundary", () => {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const read = (p: string) => readFileSync(`${root}${p}`, "utf8");

  it("card-grid is a client component that never imports the full catalog or the dataset", () => {
    const grid = read("components/tarot/card-grid.tsx");
    const lib = read("lib/tarot/library.ts");
    expect(grid).toMatch(/^(\/\/[^\n]*\n)*"use client";/);
    for (const code of [grid, lib]) {
      expect(code).not.toMatch(/from "@\/modules\/tarot"|from "@\/modules\/tarot\/index"|@\/data\//);
    }
    expect(lib).not.toMatch(/^import (?!type )[^\n]*@\/modules\/tarot\/catalog/m);
  });
});
