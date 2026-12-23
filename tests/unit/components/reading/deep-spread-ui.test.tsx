// Implements: FR-UI-014, FR-UI-015, FR-DRAW-010 — smoke render (react-dom/server) cho bước chọn spread hai nhóm, nút
// "Rút ngẫu nhiên tất cả" và bộ lá úp khi chọn 10 lá trên màn hình 320 px.
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DrawAllButton } from "@/components/reading/draw-all-button";
import { initSelection, pickAllRemaining } from "@/components/reading/selection";
import { SpreadPicker } from "@/components/reading/spread-picker";
import { FACE_DOWN_DECK_SIZE } from "@/components/tarot/deck-layout";
import { TarotDeck } from "@/components/tarot/tarot-deck";
import { SPREAD_CONFIG, SPREAD_TYPES, spreadsByGroup } from "@/modules/reading/spread-config";

const noop = () => {};

function radios(html: string): string[] {
  return [...html.matchAll(/<input\b[^>]*type="radio"[^>]*>/g)].map((m) => m[0]);
}

function attr(tag: string, name: string): string | undefined {
  return tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
}

/** Văn bản của phần tử có id cho trước (đủ cho nhãn ngắn, không lồng thẻ cùng loại). */
function textOfId(html: string, id: string): string {
  const match = html.match(new RegExp(`<(\\w+)[^>]*\\sid="${id.replace(/[:]/g, "\\:")}"[^>]*>([\\s\\S]*?)</\\1>`));
  return (match?.[2] ?? "").replace(/<[^>]+>/g, "").trim();
}

describe("spread picker (FR-UI-014)", () => {
  const html = renderToStaticMarkup(<SpreadPicker value={null} onChange={noop} name="spread_type" />);
  const inputs = radios(html);

  it("is one radiogroup of 8 native radio inputs sharing one name", () => {
    expect(html).toMatch(/role="radiogroup"/);
    expect(inputs).toHaveLength(SPREAD_TYPES.length);
    expect(inputs).toHaveLength(8);
    for (const tag of inputs) expect(attr(tag, "name")).toBe("spread_type");
    expect(inputs.map((tag) => attr(tag, "value"))).toEqual([...spreadsByGroup("quick"), ...spreadsByGroup("deep")]);
  });

  it("splits the options into the groups 'Nhanh' (3) and 'Chuyên sâu' (5)", () => {
    const groups = [...html.matchAll(/<div[^>]*role="group"[^>]*>([\s\S]*?)<\/ul><\/div>/g)].map((m) => m[0]);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatch(/<h2[^>]*>Nhanh<\/h2>/);
    expect(groups[1]).toMatch(/<h2[^>]*>Chuyên sâu<\/h2>/);
    expect(radios(groups[0]).map((tag) => attr(tag, "value"))).toEqual(["one_card", "three_cards", "week_ahead"]);
    expect(radios(groups[1]).map((tag) => attr(tag, "value"))).toEqual([
      "five_cards",
      "crossroads",
      "untangle",
      "relationship",
      "celtic_cross",
    ]);
    for (const group of groups) {
      const labelledBy = attr(group.match(/<div[^>]*role="group"[^>]*>/)![0], "aria-labelledby");
      expect(labelledBy).toBeTruthy();
      expect(group).toContain(`id="${labelledBy}"`);
    }
  });

  it.each(SPREAD_TYPES)("names %s by its label and 'N lá', and describes it by its purpose", (type) => {
    const config = SPREAD_CONFIG[type];
    const tag = inputs.find((input) => attr(input, "value") === type)!;
    const name = (attr(tag, "aria-labelledby") ?? "").split(" ").map((id) => textOfId(html, id)).join(" ");
    expect(name).toBe(`${config.label} ${config.cardCount} lá`);
    const description = (attr(tag, "aria-describedby") ?? "").split(" ").map((id) => textOfId(html, id)).join(" ");
    expect(description).toContain(config.purpose);
  });

  it("marks only deep spreads as taking longer to interpret", () => {
    const note = "Luận giải dài hơn, có thể mất 30–60 giây";
    expect(html.split(note)).toHaveLength(spreadsByGroup("deep").length + 1);
    for (const type of spreadsByGroup("deep")) {
      const tag = inputs.find((input) => attr(input, "value") === type)!;
      const description = (attr(tag, "aria-describedby") ?? "").split(" ").map((id) => textOfId(html, id)).join(" ");
      expect(description).toContain(note);
    }
    for (const type of spreadsByGroup("quick")) {
      const tag = inputs.find((input) => attr(input, "value") === type)!;
      const description = (attr(tag, "aria-describedby") ?? "").split(" ").map((id) => textOfId(html, id)).join(" ");
      expect(description).not.toContain(note);
    }
  });

  it("offers a native disclosure 'Xem các vị trí' per spread listing every position label and hint", () => {
    const disclosures = [...html.matchAll(/<details\b[^>]*>([\s\S]*?)<\/details>/g)].map((m) => m[1]);
    expect(disclosures).toHaveLength(8);
    SPREAD_TYPES.forEach((type, i) => {
      expect(disclosures[i]).toMatch(/<summary[^>]*>[\s\S]*Xem các vị trí[\s\S]*<\/summary>/);
      for (const position of SPREAD_CONFIG[type].positions) {
        expect(disclosures[i]).toContain(position.label);
        expect(disclosures[i]).toContain(position.hint);
      }
    });
  });

  it("keeps the disclosure outside the radio label, so opening it does not select the spread", () => {
    for (const label of html.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/g)) {
      expect(label[1]).not.toContain("<details");
      expect(label[1]).not.toContain("<summary");
    }
  });

  it("checks exactly the radio of the current value (controlled)", () => {
    const selected = radios(renderToStaticMarkup(<SpreadPicker value="celtic_cross" onChange={noop} />));
    const checked = selected.filter((tag) => /\schecked=""/.test(tag));
    expect(checked).toHaveLength(1);
    expect(attr(checked[0], "value")).toBe("celtic_cross");
    expect(radios(html).filter((tag) => /\schecked=""/.test(tag))).toHaveLength(0);
  });

  it("gives every radio the same generated name when no name is passed", () => {
    const names = radios(renderToStaticMarkup(<SpreadPicker value={null} onChange={noop} />)).map((tag) => attr(tag, "name"));
    expect(names[0]).toBeTruthy();
    expect(new Set(names).size).toBe(1);
  });
});

describe("draw-all button (FR-UI-015)", () => {
  function render(selection: Parameters<typeof DrawAllButton>[0]["selection"]) {
    return renderToStaticMarkup(<DrawAllButton selection={selection} onDrawAll={noop} />);
  }

  it("is a native button labelled 'Rút ngẫu nhiên tất cả', available while cards are missing", () => {
    const html = render(initSelection(10, FACE_DOWN_DECK_SIZE));
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>[\s\S]*Rút ngẫu nhiên tất cả[\s\S]*<\/button>/);
    expect(html).not.toMatch(/\saria-disabled="/);
    expect(html).not.toMatch(/\sdisabled(=""|\s|>)/);
  });

  it("is marked unavailable (but stays focusable) once the selection is complete or locked", () => {
    const complete = pickAllRemaining(initSelection(10, FACE_DOWN_DECK_SIZE));
    for (const html of [render(complete), render({ required: 3, picks: [1], locked: true })]) {
      expect(html).toContain('aria-disabled="true"');
      expect(html).not.toMatch(/\sdisabled(=""|\s|>)/);
    }
  });

  it("calls onDrawAll only while cards are missing", () => {
    const onDrawAll = vi.fn();
    const open = DrawAllButton({ selection: initSelection(3, 22), onDrawAll }) as ReactElement<{ onClick: () => void }>;
    open.props.onClick();
    expect(onDrawAll).toHaveBeenCalledTimes(1);

    const locked = DrawAllButton({
      selection: { required: 3, picks: [1, 2, 3], locked: true },
      onDrawAll,
    }) as ReactElement<{ onClick: () => void }>;
    locked.props.onClick();
    expect(onDrawAll).toHaveBeenCalledTimes(1);
  });
});

describe("face-down deck with 10 picks (FR-UI-015)", () => {
  const selection = pickAllRemaining(initSelection(10, FACE_DOWN_DECK_SIZE));
  const html = renderToStaticMarkup(
    <TarotDeck
      size={selection.deckSize}
      picks={selection.picks}
      locked={selection.locked}
      busy={false}
      animateIntro={false}
      onPick={noop}
    />,
  );
  const buttons = [...html.matchAll(/<button\b[^>]*>/g)].map((m) => m[0]);

  it("renders all 22 face-down cards and marks the 10 chosen ones", () => {
    expect(buttons).toHaveLength(22);
    expect(buttons.filter((tag) => tag.includes('aria-pressed="true"'))).toHaveLength(10);
    expect(html.match(/Đã chọn/g)).toHaveLength(10);
    selection.picks.forEach((index) => expect(buttons[index]).toContain('aria-pressed="true"'));
  });

  it("uses a fluid 5-column grid below md (no fixed width that could overflow 320 px)", () => {
    const list = html.match(/<ul\b[^>]*class="([^"]*)"/)?.[1] ?? "";
    const mobile = list.split(/\s+/).filter((cls) => !/^(sm|md|lg|xl):/.test(cls));
    expect(mobile).toEqual(expect.arrayContaining(["grid", "w-full", "grid-cols-5"]));
    expect(mobile.filter((cls) => /^(min-)?w-\[|^min-w-|^w-\d/.test(cls))).toEqual([]);
    const items = [...html.matchAll(/<li\b[^>]*class="([^"]*)"/g)].map((m) => m[1]);
    for (const cls of items.join(" ").split(/\s+/).filter((c) => !/^(sm|md|lg|xl):/.test(c))) {
      expect(cls).not.toMatch(/^(min-)?w-\[|^w-\d|^absolute$/);
    }
  });
});
