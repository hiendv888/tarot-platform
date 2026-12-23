// Implements: FR-DECK-010, FR-DECK-011, FR-CONT-004 — /cards (lưới + lọc) và /cards/[slug] (SSG, metadata, 404).
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import CardPage, * as cardModule from "@/app/cards/[slug]/page";
import CardsPage, * as cardsModule from "@/app/cards/page";
import { CardDetail } from "@/components/tarot/card-detail";
import { CardGrid } from "@/components/tarot/card-grid";
import { buildLibraryGroups } from "@/lib/tarot/library";
import { getCompleteCatalog, type TarotCard } from "@/modules/tarot";

const fool = getCompleteCatalog().bySlug.get("the-fool")!;
const params = (slug: string) => ({ params: Promise.resolve({ slug }), searchParams: Promise.resolve({}) });
const textOf = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("card grid (client component, SSR)", () => {
  const html = renderToStaticMarkup(<CardGrid groups={buildLibraryGroups(getCompleteCatalog().cards)} />);

  it("renders a labelled search box and the 5 groups with 78 card links", () => {
    expect(html).toMatch(/<label[^>]*for="card-search"[^>]*>Tìm lá bài theo tên<\/label>/);
    expect(html).toMatch(/<input[^>]*id="card-search"/);
    expect(html.match(/<h2[\s>]/g)).toHaveLength(5);
    expect(html.match(/href="\/cards\/[a-z0-9-]+"/g)).toHaveLength(78);
  });

  it("shows Vietnamese and English names and uses thumbnails, never full-size images", () => {
    const text = textOf(html);
    expect(text).toContain("Chàng Khờ");
    expect(text).toContain("The Fool");
    expect(html).toContain("thumbs%2Fthe-fool.webp");
    expect(html).not.toMatch(/cards%2F[a-z0-9-]+\.webp/);
  });
});

describe("/cards page", () => {
  it("is a static page with one h1 and the grid", () => {
    const html = renderToStaticMarkup(<CardsPage />);
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html.match(/href="\/cards\/[a-z0-9-]+"/g)).toHaveLength(78);
    expect(cardsModule.ensureStatic).toBe("navigation");
  });

  it("has title, description and Open Graph", () => {
    expect(cardsModule.metadata.title).toBeTruthy();
    expect(cardsModule.metadata.description).toBeTruthy();
    expect(cardsModule.metadata.openGraph?.title).toBeTruthy();
    expect(cardsModule.metadata.alternates?.canonical).toBe("/cards");
  });
});

describe("card detail content", () => {
  const html = renderToString(<CardDetail card={fool} />);
  const text = textOf(html);

  it("shows name VI + EN, the full image with alt text, and one h1", () => {
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(text).toContain("Chàng Khờ");
    expect(text).toContain("The Fool");
    expect(html).toMatch(/<img[^>]*alt="Lá Chàng Khờ \(The Fool\)[^"]*"/);
    expect(html).toMatch(/src="[^"]*%2Ftarot%2Fcards%2Fthe-fool\.webp/);
  });

  it("shows keywords VI + EN and meanings upright/reversed in Vietnamese with the English original", () => {
    expect(text).toContain("Từ khoá");
    expect(text).toContain(fool.keywordsVi!.upright[0]);
    expect(text).toContain(fool.keywords.reversed[0]);
    expect(text).toContain("Ý nghĩa xuôi");
    expect(text).toContain("Ý nghĩa ngược");
    expect(text).toContain(fool.meaningVi!.upright);
    expect(text).toContain(fool.meaningVi!.reversed);
    expect(html).toMatch(/<blockquote[^>]*lang="en"[^>]*>[\s\S]*Folly, mania/);
    expect(html).toMatch(/<blockquote[^>]*lang="en"[^>]*>[\s\S]*Negligence, absence/);
  });

  it("shows the description, the text source and both licenses as-is", () => {
    expect(text).toContain("Mô tả hình ảnh");
    expect(text).toContain("With light step");
    expect(text).toContain(fool.sourceReference.title);
    expect(text).toContain(fool.sourceReference.author);
    expect(text).toContain(String(fool.sourceReference.year));
    expect(text).toContain(fool.sourceReference.section!);
    expect(html).toContain(`href="${fool.sourceReference.url}"`);
    expect(html).toContain(`href="${fool.imageSource}"`);
    expect(text).toContain("Pamela Colman Smith");
    expect(text.match(/Public domain/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("shows the owner-approved Vietnamese translation without a draft note (INPUT 2026-12-23)", () => {
    expect(fool.reviewStatus).toBe("approved");
    expect(text).not.toContain("đang chờ duyệt");
  });

  it("flags a draft Vietnamese translation", () => {
    const draft: TarotCard = { ...fool, reviewStatus: "draft" };
    const out = textOf(renderToString(<CardDetail card={draft} />));
    expect(out).toContain("Bản dịch nháp — đang chờ duyệt");
    expect(out).toContain("Bản dịch tiếng Việt đang chờ duyệt");
  });

  it("falls back to the English text when there is no Vietnamese layer", () => {
    const englishOnly: TarotCard = { ...fool, keywordsVi: null, meaningVi: null, reviewStatus: "none" };
    const out = textOf(renderToString(<CardDetail card={englishOnly} />));
    expect(out).toContain("Chưa có bản dịch tiếng Việt");
    expect(out).toContain("Folly, mania");
    expect(out).not.toContain("đang chờ duyệt");
  });

  it("renders dataset text as text, never as HTML (FR-SEC-007)", () => {
    const hostile: TarotCard = {
      ...fool,
      meaningVi: { upright: "<img src=x onerror=alert(1)>", reversed: "<script>alert(2)</script>" },
    };
    const out = renderToString(<CardDetail card={hostile} />);
    expect(out).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(out).not.toContain("<img src=x");
    expect(out).not.toContain("<script>alert(2)");
  });
});

describe("/cards/[slug] route", () => {
  it("prerenders all 78 slugs and is enforced static", () => {
    const all = cardModule.generateStaticParams();
    expect(all).toHaveLength(78);
    expect(new Set(all.map((p) => p.slug)).size).toBe(78);
    expect(all).toContainEqual({ slug: "the-fool" });
    expect(cardModule.ensureStatic).toBe("navigation");
  });

  it("builds a per-card title '<nameVi> (<nameEn>) — Ý nghĩa lá bài tarot' with description and Open Graph", async () => {
    const meta = await cardModule.generateMetadata(params("the-fool"));
    expect(meta.title).toBe("Chàng Khờ (The Fool) — Ý nghĩa lá bài tarot");
    expect(String(meta.description)).toContain("Chàng Khờ");
    expect(String(meta.description).length).toBeLessThanOrEqual(200);
    expect(meta.alternates?.canonical).toBe("/cards/the-fool");
    expect(meta.openGraph?.title).toBe("Chàng Khờ (The Fool) — Ý nghĩa lá bài tarot");
    expect(JSON.stringify(meta.openGraph?.images)).toContain("/tarot/cards/the-fool.webp");
  });

  it("renders the card detail for a known slug", async () => {
    const html = renderToStaticMarkup(await CardPage(params("the-fool")));
    expect(html).toContain("Chàng Khờ");
  });

  it("calls notFound() for an unknown slug (404) and marks its metadata noindex", async () => {
    await expect(CardPage(params("khong-ton-tai"))).rejects.toMatchObject({
      digest: expect.stringMatching(/^NEXT_HTTP_ERROR_FALLBACK;404/),
    });
    const meta = await cardModule.generateMetadata(params("khong-ton-tai"));
    expect(meta.robots).toMatchObject({ index: false });
  });
});
