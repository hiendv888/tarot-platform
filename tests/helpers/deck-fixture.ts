// Implements: FR-DECK-008 — dataset tổng hợp 78 lá đúng shape crawler xuất, dùng cho test.
const SUITS = ["wands", "cups", "swords", "pentacles"] as const;
const MAJOR = ["The Fool", "The Magician", "The High Priestess", "The Empress", "The Emperor", "The Hierophant", "The Lovers", "The Chariot", "Strength", "The Hermit", "Wheel of Fortune", "Justice", "The Hanged Man", "Death", "Temperance", "The Devil", "The Tower", "The Star", "The Moon", "The Sun", "Judgement", "The World"];
const RANKS = ["Ace", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Page", "Knight", "Queen", "King"];

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

export type RawCard = Record<string, unknown>;

export function fixtureCards(contentVersion = "2026.12.23-1"): RawCard[] {
  const out: RawCard[] = [];
  const make = (id: string, name: string, arcana: string, suit: string | null, number: number) => {
    const slug = slugify(name);
    out.push({
      id, slug, name_en: name, arcana, suit, number,
      keywords: { upright: [`${slug} up`], reversed: [`${slug} down`] },
      meaning: { upright: `${name} upright meaning.`, reversed: `${name} reversed meaning.` },
      description: `${name} description.`,
      image: `/tarot/cards/${slug}.webp`, thumb: `/tarot/cards/thumbs/${slug}.webp`,
      image_source: `https://commons.wikimedia.org/wiki/File:${slug}.jpg`, image_license: "Public domain",
      source_reference: { title: "The Pictorial Key to the Tarot", author: "A. E. Waite", year: 1911, url: "https://www.gutenberg.org/ebooks/43548", license: "Public domain", section: "test" },
      content_version: contentVersion,
    });
  };
  MAJOR.forEach((name, i) => make(`major_${String(i).padStart(2, "0")}`, name, "major", null, i));
  for (const suit of SUITS) {
    RANKS.forEach((rank, i) => make(`${suit}_${String(i + 1).padStart(2, "0")}`, `${rank} of ${suit[0].toUpperCase()}${suit.slice(1)}`, "minor", suit, i + 1));
  }
  return out;
}

export function fixtureVi(cards: RawCard[]) {
  const entries = cards.map((c) => [
    c.slug as string,
    {
      name_vi: c.slug === "the-fool" ? "Chàng Khờ" : `VI ${c.name_en as string}`,
      keywords_vi: { upright: ["xuôi"], reversed: ["ngược"] },
      meaning_vi: { upright: "Nghĩa xuôi.", reversed: "Nghĩa ngược." },
    },
  ]);
  return { content_version: "2026.12.23-1", review_status: "draft", translator: "machine-assisted", cards: Object.fromEntries(entries) };
}
