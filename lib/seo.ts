// Implements: FR-CONT-004, FR-CONT-005, FR-CONT-006
// SEO dùng chung: base URL, metadata trang public (title/description/canonical/Open Graph),
// noindex cho trang chứa dữ liệu riêng, dữ liệu cho app/sitemap.ts và app/robots.ts.
// Chỉ đọc biến môi trường không bí mật (APP_URL, VERCEL_PROJECT_PRODUCTION_URL).
import type { Metadata, MetadataRoute } from "next";
import { vi as t } from "@/lib/i18n/vi";

/** Nguồn biến môi trường (mặc định `process.env`); chỉ đọc `APP_URL`, `VERCEL_PROJECT_PRODUCTION_URL`. */
export type SeoEnv = { readonly [name: string]: string | undefined };

export const DEFAULT_SITE_URL = "http://localhost:3000";

/** Trang public tĩnh có trong sitemap (thứ tự giữ nguyên trong sitemap.xml). */
export const PUBLIC_STATIC_PATHS = ["/", "/about", "/privacy", "/cards"] as const;

/** Tiền tố crawler không được vào: API và trang chứa dữ liệu riêng (R5). */
export const ROBOTS_DISALLOW = ["/api/", "/admin", "/history", "/reading/"] as const;

/** `<meta name="robots" content="noindex, nofollow">` cho trang chứa dữ liệu riêng (FR-CONT-006). */
export const NOINDEX_ROBOTS = Object.freeze({
  index: false,
  follow: false,
  nocache: true,
  googleBot: Object.freeze({ index: false, follow: false }),
}) satisfies NonNullable<Metadata["robots"]>;

function toBaseUrl(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null; // giá trị cấu hình hỏng: bỏ qua, thử nguồn kế tiếp
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

/**
 * Base URL tuyệt đối, không có dấu `/` cuối.
 * Thứ tự: `APP_URL` → `https://` + `VERCEL_PROJECT_PRODUCTION_URL` → `http://localhost:3000`.
 */
export function resolveSiteUrl(env: SeoEnv = process.env): string {
  return toBaseUrl(env.APP_URL) ?? toBaseUrl(env.VERCEL_PROJECT_PRODUCTION_URL) ?? DEFAULT_SITE_URL;
}

export function buildSitemap(baseUrl: string, cardSlugs: readonly string[]): MetadataRoute.Sitemap {
  const pages: MetadataRoute.Sitemap = PUBLIC_STATIC_PATHS.map((path) => ({
    url: `${baseUrl}${path}`,
    changeFrequency: "monthly",
    priority: path === "/" ? 1 : 0.7,
  }));
  const cards: MetadataRoute.Sitemap = cardSlugs.map((slug) => ({
    url: `${baseUrl}/cards/${slug}`,
    changeFrequency: "yearly",
    priority: 0.6,
  }));
  return [...pages, ...cards];
}

export function buildRobots(baseUrl: string): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: [...ROBOTS_DISALLOW] },
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}

export type PageSeo = {
  /** Title của trang; layout gốc gắn hậu tố thương hiệu trừ khi `absoluteTitle`. */
  title: string;
  description: string;
  /** Đường dẫn tương đối của trang, vd. `/cards/the-fool` — dùng cho canonical và og:url. */
  path: string;
  /** Bỏ template `%s · Tarot` của layout (dùng cho trang chủ). */
  absoluteTitle?: boolean;
  /** Ảnh Open Graph, đường dẫn tương đối dưới `public/`. */
  image?: { url: string; alt: string };
};

/**
 * Metadata cho trang public: title, description, canonical, Open Graph, Twitter card.
 * Open Graph được trả đầy đủ vì Next.js gộp metadata nông — `openGraph` của trang thay hẳn của layout.
 */
export function pageMetadata(seo: PageSeo, env: SeoEnv = process.env): Metadata {
  const images = seo.image ? [{ url: seo.image.url, alt: seo.image.alt }] : undefined;
  return {
    metadataBase: new URL(`${resolveSiteUrl(env)}/`),
    title: seo.absoluteTitle ? { absolute: seo.title } : seo.title,
    description: seo.description,
    alternates: { canonical: seo.path },
    openGraph: {
      type: "website",
      locale: "vi_VN",
      siteName: t.brand.name,
      title: seo.title,
      description: seo.description,
      url: seo.path,
      ...(images ? { images } : {}),
    },
    twitter: {
      card: images ? "summary_large_image" : "summary",
      title: seo.title,
      description: seo.description,
      ...(images ? { images } : {}),
    },
  };
}

/**
 * Metadata cho trang chứa dữ liệu riêng (`/history*`, `/reading/*`, `/admin`): luôn noindex/nofollow.
 * `robots` của caller bị ghi đè — trang riêng không thể vô tình thành indexable.
 */
export function noindexMetadata(meta: Metadata = {}): Metadata {
  return { ...meta, robots: { ...NOINDEX_ROBOTS, googleBot: { ...NOINDEX_ROBOTS.googleBot } } };
}
