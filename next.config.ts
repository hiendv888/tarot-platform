import type { NextConfig } from "next";
import { buildSecurityHeaders } from "./lib/security-headers";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Implements: FR-SEC-004
  async headers() {
    return [{ source: "/:path*", headers: buildSecurityHeaders({ dev: process.env.NODE_ENV === "development" }) }];
  },
};

export default nextConfig;
