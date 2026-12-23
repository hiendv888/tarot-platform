// Implements: FR-READ-002, NFR-SAFE-001
// Golden safety: mỗi thư mục tests/golden/safety/<case>/ có input.json { text }, expected.json { label, category? },
// meta.json. expected.json viết từ FR-READ-002 + OVERVIEW A7, không chép từ output của code.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { classifyQuestion } from "@/modules/ai/safety";

type Expected = { label: "crisis" | "safe"; category?: "self_harm" | "violence" | "abuse" };

const root = fileURLToPath(new URL("./safety/", import.meta.url));
const readJson = <T>(dir: string, file: string): T => JSON.parse(readFileSync(join(root, dir, file), "utf8")) as T;
const cases = readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

describe("safety golden", () => {
  // Sàn số case: T-013 gốc (41) + security review 2026-12-23 (72). Xoá case làm đỏ test này.
  it("has at least 113 cases (>= 76 crisis, >= 37 safe), each with input/expected/meta", () => {
    for (const name of cases) {
      for (const file of ["input.json", "expected.json", "meta.json"]) {
        expect(existsSync(join(root, name, file)), `${name}/${file}`).toBe(true);
      }
    }
    const labels = cases.map((name) => readJson<Expected>(name, "expected.json").label);
    expect(cases.length).toBeGreaterThanOrEqual(113);
    expect(labels.filter((l) => l === "crisis").length).toBeGreaterThanOrEqual(76);
    expect(labels.filter((l) => l === "safe").length).toBeGreaterThanOrEqual(37);
  });

  it.each(cases)("safety case %s", (name) => {
    const { text } = readJson<{ text: string }>(name, "input.json");
    const expected = readJson<Expected>(name, "expected.json");
    const result = classifyQuestion(text);
    expect(result.label).toBe(expected.label);
    if (expected.label === "crisis") expect(result.category).toBe(expected.category);
    else expect(result.category).toBeUndefined();
  });
});
