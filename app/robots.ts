// Implements: FR-CONT-005 — /robots.txt: cấm /api/, /admin, /history, /reading/; trỏ tới sitemap.
import type { MetadataRoute } from "next";
import { buildRobots, resolveSiteUrl } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  return buildRobots(resolveSiteUrl());
}
