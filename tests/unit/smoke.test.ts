// Implements: FR-OPS-001 — xác nhận alias `@/` và môi trường test hoạt động.
import { describe, expect, it } from "vitest";
import pkg from "@/package.json";

describe("tooling smoke", () => {
  it("resolves the @/ alias to the repo root", () => {
    expect(pkg.name).toBe("tarot-platform");
  });
});
