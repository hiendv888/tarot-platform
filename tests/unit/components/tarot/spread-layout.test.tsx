// Implements: FR-UI-015, FR-DRAW-010 — bố cục kết quả theo `layout` của spread: hàng (1–4 lá), lưới có nhãn + mô tả vị
// trí (Năm lá, Hai người…), Thập tự Celtic (chữ thập 6 lá, lá 2 nằm ngang đè lá 1, cột 4 lá từ dưới lên); dưới 640 px
// Thập tự Celtic thành lưới 2 cột đánh số, không cuộn ngang ở 320 px.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SpreadLayout, celticCrossSlots } from "@/components/tarot/spread-layout";
import { SPREAD_CONFIG, SPREAD_TYPES, type SpreadType } from "@/modules/reading/spread-config";

function render(spread: SpreadType): string {
  return renderToStaticMarkup(
    <SpreadLayout spread={spread} renderCard={(position, index) => <i data-card={index}>{`card:${position.key}`}</i>} />,
  );
}

/** Các <li> mang data-position, theo thứ tự DOM. */
function slots(html: string): { key: string; tag: string; body: string }[] {
  return [...html.matchAll(/<li\b([^>]*\sdata-position="([^"]+)"[^>]*)>([\s\S]*?)<\/li>/g)].map((m) => ({
    key: m[2],
    tag: m[1],
    body: m[3],
  }));
}

/** Class không có tiền tố breakpoint — tức là áp dụng ở màn hình hẹp nhất (320 px). */
function baseClasses(html: string): string[] {
  return [...html.matchAll(/\sclass="([^"]*)"/g)]
    .flatMap((m) => m[1].split(/\s+/))
    .filter((cls) => cls && !/^(sm|md|lg|xl|2xl):/.test(cls));
}

describe("celticCrossSlots", () => {
  const map = celticCrossSlots();

  it("has one slot per Celtic Cross position, in position order", () => {
    expect(map).toHaveLength(SPREAD_CONFIG.celtic_cross.cardCount);
    expect(map.map((slot) => slot.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("places the cross: 1 centre, 2 over 1 turned 90°, 3 top, 4 bottom, 5 left, 6 right", () => {
    const cell = (i: number) => ({ part: map[i].part, row: map[i].row, column: map[i].column });
    expect(cell(0)).toEqual({ part: "cross", row: 2, column: 2 });
    expect(cell(1)).toEqual({ part: "cross", row: 2, column: 2 });
    expect(cell(2)).toEqual({ part: "cross", row: 1, column: 2 });
    expect(cell(3)).toEqual({ part: "cross", row: 3, column: 2 });
    expect(cell(4)).toEqual({ part: "cross", row: 2, column: 1 });
    expect(cell(5)).toEqual({ part: "cross", row: 2, column: 3 });
  });

  it("turns only card 2", () => {
    expect(map.map((slot) => slot.rotateDeg)).toEqual([0, 90, 0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it("stacks the staff on the right from 7 at the bottom to 10 at the top", () => {
    expect(map.slice(6).map((slot) => [slot.part, slot.row, slot.column])).toEqual([
      ["staff", 4, 1],
      ["staff", 3, 1],
      ["staff", 2, 1],
      ["staff", 1, 1],
    ]);
  });

  it("gives each slot a CSS grid-area inside its part; 1 and 2 share the centre cell", () => {
    for (const slot of map) expect(slot.gridArea).toMatch(/^\d+ \/ \d+ \/ span \d+ \/ span 1$/);
    expect(map[0].gridArea).toBe(map[1].gridArea);
    const cross = map.slice(0, 6).filter((_, i) => i !== 1);
    expect(new Set(cross.map((slot) => slot.gridArea)).size).toBe(5);
    expect(new Set(map.slice(6).map((slot) => slot.gridArea)).size).toBe(4);
  });

  it("puts the captions of the two centre cards on opposite sides so they never overlap", () => {
    expect(map[0].caption).not.toBe(map[1].caption);
  });

  it("is deterministic", () => {
    expect(celticCrossSlots()).toEqual(map);
  });
});

describe("SpreadLayout", () => {
  it.each(SPREAD_TYPES)("renders one numbered, labelled slot per %s position with the page's card", (type) => {
    const html = render(type);
    const found = slots(html);
    const positions = SPREAD_CONFIG[type].positions;
    expect(found.map((slot) => slot.key)).toEqual(positions.map((p) => p.key));
    found.forEach((slot, i) => {
      expect(slot.body).toContain(positions[i].label);
      expect(slot.body).toMatch(new RegExp(`>${i + 1}<`));
      expect(slot.body).toContain(`data-card="${i}"`);
      expect(slot.body).toContain(`card:${positions[i].key}`);
    });
    expect(html).toContain(`data-layout="${SPREAD_CONFIG[type].layout}"`);
  });

  it("names the arrangement after the spread", () => {
    expect(render("crossroads")).toContain('aria-label="Các vị trí trong trải bài Ngã rẽ"');
  });

  it.each(["five_cards", "relationship"] as const)("lays %s out as a 2–3 column grid with each position's hint", (type) => {
    const html = render(type);
    expect(html).toContain('data-layout="grid"');
    const found = slots(html);
    expect(found).toHaveLength(SPREAD_CONFIG[type].cardCount);
    found.forEach((slot, i) => expect(slot.body).toContain(SPREAD_CONFIG[type].positions[i].hint));
    expect(html).toMatch(/basis-\[calc\(50%/);
    expect(html).toMatch(/sm:basis-\[calc\(33\.333%/);
  });

  it("keeps quick spreads in a single row", () => {
    for (const type of ["one_card", "three_cards", "week_ahead"] as const) {
      expect(render(type)).toContain('data-layout="row"');
    }
  });

  describe("celtic_cross", () => {
    const html = render("celtic_cross");
    const found = slots(html);

    it("renders 10 labelled slots: 6 in the cross list and 4 in the staff list numbered from 7", () => {
      expect(found).toHaveLength(10);
      const lists = [...html.matchAll(/<ol\b([^>]*)>([\s\S]*?)<\/ol>/g)];
      expect(lists).toHaveLength(2);
      expect(slots(lists[0][0])).toHaveLength(6);
      expect(slots(lists[1][0])).toHaveLength(4);
      expect(lists[1][1]).toContain('start="7"');
    });

    it("places every slot on its grid-area from celticCrossSlots (sm and up)", () => {
      const map = celticCrossSlots();
      found.forEach((slot, i) => {
        expect(slot.tag).toContain(`--cc-area:${map[i].gridArea}`);
        expect(slot.tag).toMatch(/sm:\[grid-area:var\(--cc-area\)\]/);
      });
    });

    it("turns card 2 by 90° across card 1 from sm up, and no other card", () => {
      expect(found[1].body).toMatch(/class="[^"]*sm:rotate-90[^"]*"/);
      found.forEach((slot, i) => {
        if (i !== 1) expect(slot.body).not.toContain("rotate-90");
      });
    });

    it("degrades to a numbered 2-column grid below 640 px: nothing turned, no fixed widths", () => {
      const base = baseClasses(html);
      expect(base).toContain("grid-cols-2");
      expect(base.filter((cls) => /rotate|translate|^absolute$|^(min-)?w-\[|^w-\d|^w-\(/.test(cls))).toEqual([]);
    });
  });
});
