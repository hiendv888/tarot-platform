// Implements: FR-SEC-004
import { describe, expect, it } from "vitest";
import nextConfig from "@/next.config";
import { buildSecurityHeaders } from "@/lib/security-headers";

describe("security headers", () => {
  it("applies to every route", async () => {
    const rules = await nextConfig.headers!();
    expect(rules.some((r) => r.source === "/:path*")).toBe(true);
  });

  it("sends CSP, nosniff, referrer and permissions policies", () => {
    const h = Object.fromEntries(buildSecurityHeaders({ dev: false }).map((x) => [x.key.toLowerCase(), x.value]));
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["permissions-policy"]).toContain("camera=()");
    expect(h["permissions-policy"]).toContain("microphone=()");
    expect(h["permissions-policy"]).toContain("geolocation=()");
    const csp = h["content-security-policy"];
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).not.toContain("unsafe-eval");
  });

  it("allows unsafe-eval only in development (React dev tooling)", () => {
    const csp = buildSecurityHeaders({ dev: true }).find((x) => x.key === "Content-Security-Policy")!.value;
    expect(csp).toContain("'unsafe-eval'");
  });
});
