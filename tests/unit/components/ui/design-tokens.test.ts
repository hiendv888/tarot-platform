// Implements: FR-UI-001, FR-UI-006 — token "Minimal Mystic" trong app/globals.css, độ tương phản, reduced motion.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(fileURLToPath(new URL("../../../../app/globals.css", import.meta.url)), "utf8");

function token(name: string): string {
  const match = css.match(new RegExp(`--${name}\\s*:\\s*([^;]+);`));
  if (!match) throw new Error(`token --${name} không có trong app/globals.css`);
  return match[1].trim();
}

function luminance(hex: string): number {
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("design tokens Minimal Mystic", () => {
  it("defines the four brand colours exactly as FR-UI-001", () => {
    expect(token("color-bg").toUpperCase()).toBe("#171326");
    expect(token("color-surface").toUpperCase()).toBe("#30244D");
    expect(token("color-gold").toUpperCase()).toBe("#C8A66A");
    expect(token("color-crystal").toUpperCase()).toBe("#B69BE8");
  });

  it("uses Be Vietnam Pro for body and Cormorant Garamond for headings", () => {
    expect(token("font-body")).toContain("Be Vietnam Pro");
    expect(token("font-heading")).toContain("Cormorant Garamond");
  });

  it.each(["color-text", "color-text-muted", "color-gold", "color-crystal", "color-danger", "color-success"])(
    "%s has text contrast >= 4.5:1 on bg and surface",
    (name) => {
      expect(contrast(token(name), token("color-bg"))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token(name), token("color-surface"))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("keeps dark text on the gold CTA readable (>= 4.5:1)", () => {
    expect(contrast(token("color-on-gold"), token("color-gold"))).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps form control borders visible (>= 3:1 on bg and surface)", () => {
    expect(contrast(token("color-line-strong"), token("color-bg"))).toBeGreaterThanOrEqual(3);
    expect(contrast(token("color-line-strong"), token("color-surface"))).toBeGreaterThanOrEqual(3);
  });

  it("draws a gold focus ring for keyboard focus", () => {
    expect(css).toMatch(/:focus-visible\s*\{[^}]*outline[^}]*var\(--color-gold\)/);
  });

  it("neutralises CSS animation under prefers-reduced-motion: reduce", () => {
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  });
});
