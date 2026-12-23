// Implements: FR-OPS-001 — CI chạy đủ cổng chất lượng và mọi lệnh trong workflow tồn tại.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ci = readFileSync(".github/workflows/ci.yml", "utf8");
const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };

describe("CI workflow", () => {
  it.each(["prisma validate", "npm run lint", "npm run typecheck", "npm test", "npm run test:integration", "npm run test:golden", "npm run build", "npm run scan:bundle"])(
    "runs %s",
    (step) => {
      expect(ci).toContain(step);
    },
  );

  it("runs the Playwright e2e job after the quality gate (T-032)", () => {
    expect(ci).toMatch(/\n {2}e2e:\n {4}needs: quality\n/);
    expect(ci).toContain("npx playwright install --with-deps chromium");
    expect(ci).toContain("npm run e2e");
  });

  it("uses a PostgreSQL service for integration tests", () => {
    expect(ci).toMatch(/services:\s*\n\s*postgres:/);
    expect(ci).toContain("TEST_DATABASE_URL");
  });

  it("only references npm scripts that exist", () => {
    const used = [...ci.matchAll(/npm run ([\w:-]+)/g)].map((m) => m[1]);
    for (const name of used) expect(pkg.scripts[name], name).toBeDefined();
  });

  it("pins third-party actions by commit SHA", () => {
    const uses = [...ci.matchAll(/uses:\s*([^\s#]+)/g)].map((m) => m[1]);
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) expect(u).toMatch(/@[0-9a-f]{40}$/);
  });

  it("does not embed secret literals", () => {
    expect(ci).not.toMatch(/sk-[A-Za-z0-9]{20,}/);
  });
});
