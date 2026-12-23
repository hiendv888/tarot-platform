// Implements: FR-CONT-004, FR-CONT-005, FR-CONT-006 — base URL, sitemap 82 URL, robots, metadata mặc định + noindex.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import {
  buildSitemap,
  DEFAULT_SITE_URL,
  NOINDEX_ROBOTS,
  noindexMetadata,
  pageMetadata,
  resolveSiteUrl,
  ROBOTS_DISALLOW,
} from "@/lib/seo";

describe("resolveSiteUrl (base URL cho sitemap/robots/metadata)", () => {
  it("prefers APP_URL and strips trailing slashes", () => {
    expect(
      resolveSiteUrl({ APP_URL: "https://tarot.example/", VERCEL_PROJECT_PRODUCTION_URL: "tarot.vercel.app" }),
    ).toBe("https://tarot.example");
  });

  it("falls back to VERCEL_PROJECT_PRODUCTION_URL with an https:// prefix", () => {
    expect(resolveSiteUrl({ VERCEL_PROJECT_PRODUCTION_URL: "tarot.vercel.app" })).toBe("https://tarot.vercel.app");
  });

  it("skips a blank or invalid APP_URL instead of producing a broken base", () => {
    expect(resolveSiteUrl({ APP_URL: "   ", VERCEL_PROJECT_PRODUCTION_URL: "tarot.vercel.app" })).toBe(
      "https://tarot.vercel.app",
    );
    expect(resolveSiteUrl({ APP_URL: "http://", VERCEL_PROJECT_PRODUCTION_URL: "tarot.vercel.app" })).toBe(
      "https://tarot.vercel.app",
    );
  });

  it("falls back to http://localhost:3000 when nothing is configured", () => {
    expect(resolveSiteUrl({})).toBe("http://localhost:3000");
    expect(DEFAULT_SITE_URL).toBe("http://localhost:3000");
  });
});

describe("sitemap", () => {
  beforeEach(() => {
    vi.stubEnv("APP_URL", "https://tarot.example");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("lists exactly 82 unique URLs: 4 public pages + 78 card pages", () => {
    const urls = sitemap().map((e) => e.url);
    expect(urls).toHaveLength(82);
    expect(new Set(urls).size).toBe(82);
  });

  it("includes /, /about, /privacy, /cards and every /cards/{slug} on the configured base", () => {
    const urls = sitemap().map((e) => e.url);
    expect(urls).toEqual(
      expect.arrayContaining([
        "https://tarot.example/",
        "https://tarot.example/about",
        "https://tarot.example/privacy",
        "https://tarot.example/cards",
        "https://tarot.example/cards/the-fool",
        "https://tarot.example/cards/king-of-pentacles",
      ]),
    );
    expect(urls.filter((u) => u.startsWith("https://tarot.example/cards/"))).toHaveLength(78);
    expect(urls.every((u) => u.startsWith("https://tarot.example/"))).toBe(true);
  });

  it("never lists private or API routes", () => {
    const urls = sitemap().map((e) => e.url);
    expect(urls.some((u) => /\/(api|admin|history|reading)(\/|$)/.test(u))).toBe(false);
  });

  it("uses the Vercel production host when APP_URL is absent", () => {
    vi.stubEnv("APP_URL", "");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "tarot-prod.vercel.app");
    expect(sitemap()[0].url).toBe("https://tarot-prod.vercel.app/");
  });

  it("buildSitemap maps slugs without touching the catalog", () => {
    const entries = buildSitemap("https://x.test", ["a", "b"]);
    expect(entries.map((e) => e.url)).toEqual([
      "https://x.test/",
      "https://x.test/about",
      "https://x.test/privacy",
      "https://x.test/cards",
      "https://x.test/cards/a",
      "https://x.test/cards/b",
    ]);
  });
});

describe("robots", () => {
  beforeEach(() => {
    vi.stubEnv("APP_URL", "https://tarot.example");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("disallows /api/, /admin, /history, /reading/ for every crawler", () => {
    const result = robots();
    const rules = Array.isArray(result.rules) ? result.rules : [result.rules];
    expect(rules).toHaveLength(1);
    expect(rules[0].userAgent).toBe("*");
    expect(rules[0].allow).toBe("/");
    expect(rules[0].disallow).toEqual(["/api/", "/admin", "/history", "/reading/"]);
    expect(ROBOTS_DISALLOW).toEqual(["/api/", "/admin", "/history", "/reading/"]);
  });

  it("points crawlers at the sitemap on the configured base", () => {
    expect(robots().sitemap).toBe("https://tarot.example/sitemap.xml");
  });
});

describe("page metadata helpers", () => {
  const env = { APP_URL: "https://tarot.example" };

  it("pageMetadata sets title, description, canonical and a complete Open Graph block", () => {
    const meta = pageMetadata({ title: "Giới thiệu", description: "Mô tả trang.", path: "/about" }, env);
    expect(meta.title).toBe("Giới thiệu");
    expect(meta.description).toBe("Mô tả trang.");
    expect(meta.metadataBase?.toString()).toBe("https://tarot.example/");
    expect(meta.alternates?.canonical).toBe("/about");
    expect(meta.openGraph).toMatchObject({
      type: "website",
      locale: "vi_VN",
      siteName: "Tarot",
      title: "Giới thiệu",
      description: "Mô tả trang.",
      url: "/about",
    });
    expect(meta.robots).toBeUndefined();
  });

  it("pageMetadata supports an absolute title (trang chủ) and an Open Graph image", () => {
    const meta = pageMetadata(
      {
        title: "Tarot — Trang chủ",
        description: "d",
        path: "/",
        absoluteTitle: true,
        image: { url: "/tarot/cards/the-fool.webp", alt: "The Fool" },
      },
      env,
    );
    expect(meta.title).toEqual({ absolute: "Tarot — Trang chủ" });
    expect(meta.openGraph?.images).toEqual([{ url: "/tarot/cards/the-fool.webp", alt: "The Fool" }]);
  });

  it("noindexMetadata marks private pages noindex/nofollow and keeps the given fields", () => {
    const meta = noindexMetadata({ title: "Lịch sử" });
    expect(meta.title).toBe("Lịch sử");
    expect(meta.robots).toEqual(NOINDEX_ROBOTS);
    expect(NOINDEX_ROBOTS).toMatchObject({ index: false, follow: false });
    expect(noindexMetadata().robots).toEqual(NOINDEX_ROBOTS);
  });

  it("noindexMetadata cannot be overridden back to indexable by the caller", () => {
    const meta = noindexMetadata({ title: "Kết quả", robots: { index: true, follow: true } });
    expect(meta.robots).toEqual(NOINDEX_ROBOTS);
  });
});
