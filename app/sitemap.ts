// Implements: FR-CONT-005 — /sitemap.xml: 4 trang public + 78 trang lá (82 URL), base từ lib/seo.
// Catalog thiếu/hỏng ⇒ getCompleteCatalog ném lỗi ⇒ build fail, không xuất sitemap thiếu lá (fail closed).
import type { MetadataRoute } from "next";
import { buildSitemap, resolveSiteUrl } from "@/lib/seo";
import { getCompleteCatalog } from "@/modules/tarot";

export default function sitemap(): MetadataRoute.Sitemap {
  return buildSitemap(
    resolveSiteUrl(),
    getCompleteCatalog().cards.map((card) => card.slug),
  );
}
