// Implements: FR-SEC-008
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scanDirectory } from "@/scripts/scan-bundle.mjs";

function bundle(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "scan-"));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
}

describe("scan-bundle", () => {
  it("passes a clean bundle", () => {
    expect(scanDirectory(bundle({ "chunks/a.js": "console.info('ok')" }), {})).toEqual([]);
  });

  it("flags secret variable names and key-shaped literals", () => {
    const hits = scanDirectory(bundle({ "chunks/a.js": 'x="OPENAI_API_KEY";y="sk-abcdefghijklmnopqrstuvwx"' }), {});
    expect(hits.map((h) => h.rule).sort()).toEqual(["key-literal", "secret-name"]);
  });

  it("flags actual secret values present in the build environment", () => {
    const value = "super-secret-session-value-123456";
    const hits = scanDirectory(bundle({ "chunks/b.js": `const s="${value}"` }), { ANONYMOUS_SESSION_SECRET: value });
    expect(hits.some((h) => h.rule === "env-value")).toBe(true);
  });
});
