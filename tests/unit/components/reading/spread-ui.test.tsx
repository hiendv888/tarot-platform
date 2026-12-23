// Implements: FR-UI-005, FR-UI-006, FR-UI-009, FR-UI-011 — smoke render (react-dom/server) cho bộ úp, lá lật,
// màn hình hỗ trợ khủng hoảng và metadata trang /reading/spread.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { metadata } from "@/app/reading/spread/page";
import { crisisResourcesFrom } from "@/components/reading/api-client";
import { SupportScreen } from "@/components/reading/support-screen";
import { CardFlip } from "@/components/tarot/card-flip";
import { cardAccessibleLabel } from "@/components/tarot/tarot-card";
import { TarotDeck } from "@/components/tarot/tarot-deck";
import { CRISIS_MESSAGE } from "@/modules/ai/support-resources";

const noop = () => {};

const death = {
  name_vi: "Cái Chết",
  name_en: "Death",
  orientation: "reversed" as const,
  image: "/tarot/cards/death.webp",
};

function buttons(html: string): string[] {
  return [...html.matchAll(/<button\b[^>]*>/g)].map((m) => m[0]);
}

describe("support screen (422 CRISIS_DETECTED)", () => {
  const html = renderToStaticMarkup(<SupportScreen resources={crisisResourcesFrom(undefined)} />);

  it("shows the caring message", () => {
    expect(html).toContain(CRISIS_MESSAGE);
  });

  it.each(["115", "113", "111"])("offers a tappable tel:%s link", (number) => {
    expect(html).toMatch(new RegExp(`<a[^>]*href="tel:${number}"`));
    expect(html).toContain(number);
  });

  it("offers a way back to the home page", () => {
    expect(html).toMatch(/<a[^>]*href="\/"[^>]*>[^<]*Quay về trang chủ/);
  });

  it("shows no card at all", () => {
    expect(html).not.toContain("<img");
    expect(html).not.toContain("Lá bài số");
    expect(html).not.toMatch(/tarot\/cards/);
  });

  it("renders server-provided labels as text", () => {
    const escaped = renderToStaticMarkup(
      <SupportScreen resources={[{ label: "<b>Cấp cứu</b>", number: "115", href: "tel:115" }]} />,
    );
    expect(escaped).toContain("&lt;b&gt;Cấp cứu&lt;/b&gt;");
    expect(escaped).not.toContain("<b>Cấp cứu</b>");
  });
});

describe("face-down deck", () => {
  it("renders one native button per card labelled 'Lá bài số N'", () => {
    const html = renderToStaticMarkup(
      <TarotDeck size={22} picks={[]} locked={false} busy={false} animateIntro={false} onPick={noop} />,
    );
    const tags = buttons(html);
    expect(tags).toHaveLength(22);
    tags.forEach((tag, i) => {
      expect(tag).toContain(`aria-label="Lá bài số ${i + 1}"`);
      expect(tag).toContain('type="button"');
    });
  });

  it("marks chosen cards as pressed with the 'Đã chọn' badge", () => {
    const html = renderToStaticMarkup(
      <TarotDeck size={22} picks={[2, 5]} locked={false} busy={false} animateIntro={false} onPick={noop} />,
    );
    const tags = buttons(html);
    expect(tags[2]).toContain('aria-pressed="true"');
    expect(tags[5]).toContain('aria-pressed="true"');
    expect(tags[0]).toContain('aria-pressed="false"');
    expect(html.match(/Đã chọn/g)).toHaveLength(2);
  });

  it("keeps cards focusable but marks them unavailable once the selection is complete", () => {
    const html = renderToStaticMarkup(
      <TarotDeck size={12} picks={[0]} locked busy animateIntro={false} onPick={noop} />,
    );
    for (const tag of buttons(html)) {
      expect(tag).toContain('aria-disabled="true"');
      expect(tag).not.toMatch(/\sdisabled(=""|\s|>)/);
    }
  });

  it("positions the fan with deterministic CSS variables", () => {
    const props = { size: 22, picks: [], locked: false, busy: false, animateIntro: false, onPick: noop };
    const a = renderToStaticMarkup(<TarotDeck {...props} />);
    const b = renderToStaticMarkup(<TarotDeck {...props} />);
    expect(a).toBe(b);
    expect(a).toContain("--fan-left");
  });
});

describe("card flip", () => {
  it("does not reveal the card before it is flipped", () => {
    const html = renderToStaticMarkup(
      <CardFlip card={death} flipped={false} instant={false} positionLabel="Hiện tại" />,
    );
    const label = html.match(/role="img"[^>]*aria-label="([^"]*)"/)?.[1] ?? html.match(/aria-label="([^"]*)"[^>]*role="img"/)?.[1];
    expect(label).toBeDefined();
    expect(label).toContain("Hiện tại");
    expect(label).not.toContain("Cái Chết");
  });

  it("labels a revealed reversed card with its name and orientation, and turns the image 180°", () => {
    const html = renderToStaticMarkup(<CardFlip card={death} flipped instant positionLabel="Hiện tại" />);
    expect(html).toContain("Cái Chết");
    expect(html).toMatch(/aria-label="[^"]*Cái Chết[^"]*Ngược[^"]*"/);
    expect(html).toMatch(/<img[^>]*class="[^"]*rotate-180[^"]*"[^>]*>|<img[^>]*src="\/tarot\/cards\/death\.webp"[^>]*class="[^"]*rotate-180/);
    expect(html).toContain('src="/tarot/cards/death.webp"');
    expect(html).toContain("Ngược");
  });

  it("shows the face straight away without a 3D flip when motion is reduced or skipped", () => {
    const html = renderToStaticMarkup(<CardFlip card={death} flipped instant positionLabel="Hiện tại" />);
    expect(html).not.toContain("rotateY");
  });

  it("does not turn an upright card", () => {
    const html = renderToStaticMarkup(
      <CardFlip card={{ ...death, orientation: "upright" }} flipped instant positionLabel="Hiện tại" />,
    );
    expect(html).not.toContain("rotate-180");
    expect(html).toMatch(/aria-label="[^"]*Cái Chết[^"]*Xuôi[^"]*"/);
  });
});

describe("card accessible label", () => {
  it("includes the Vietnamese and English names, the orientation and the position", () => {
    const label = cardAccessibleLabel(death, "Tương lai");
    expect(label).toContain("Cái Chết");
    expect(label).toContain("Death");
    expect(label).toContain("Ngược");
    expect(label).toContain("Tương lai");
  });
});

describe("/reading/spread page", () => {
  it("is not indexed (private reading flow)", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});
