// Implements: FR-UI-001, FR-UI-002 — Header (logo + nav) và Footer (giới thiệu, privacy, tuyên bố tham khảo).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { vi as t } from "@/lib/i18n/vi";

describe("site header", () => {
  const html = renderToStaticMarkup(<SiteHeader />);

  it("links the logo to the home page", () => {
    expect(html).toMatch(/<a[^>]*href="\/"/);
  });

  it.each([
    ["/reading/new", "Trải bài"],
    ["/cards", "Lá bài"],
    ["/history", "Lịch sử"],
    ["/about", "Giới thiệu"],
  ])("has nav link %s labelled %s", (href, label) => {
    expect(html).toMatch(new RegExp(`<a[^>]*href="${href}"[^>]*>${label}</a>`));
  });

  it("labels the navigation landmark", () => {
    expect(html).toMatch(/<nav[^>]*aria-label="[^"]+"/);
  });
});

describe("site footer", () => {
  const html = renderToStaticMarkup(<SiteFooter />);

  it("shows the fixed reference-only disclaimer", () => {
    expect(t.disclaimer).toBe(
      "Kết quả tarot chỉ mang tính tham khảo, không thay thế tư vấn y tế, pháp lý hay tài chính.",
    );
    expect(html).toContain(t.disclaimer);
  });

  it("links to the privacy page", () => {
    expect(html).toMatch(/<a[^>]*href="\/privacy"/);
  });
});
