// Implements: FR-OPS-001 — 3 project test theo specs/TECHNICAL.md §Lệnh chuẩn.
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@\//, replacement: `${root}` },
      // `server-only` ném lỗi ngoài React Server runtime; trong test thay bằng module rỗng.
      { find: /^server-only$/, replacement: `${root}tests/helpers/server-only-stub.ts` },
    ],
  },
  test: {
    environment: "node",
    coverage: {
      provider: "v8",
      include: ["modules/**/*.ts", "lib/**/*.ts"],
      exclude: ["**/*.d.ts", "**/index.ts"],
      reporter: ["text-summary", "json-summary", "html"],
    },
    projects: [
      {
        extends: true,
        test: { name: "unit", include: ["tests/unit/**/*.test.{ts,tsx}"] },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          globalSetup: ["tests/helpers/integration-global-setup.ts"],
          env: { NODE_ENV: "test" },
          fileParallelism: false,
          testTimeout: 20_000,
          hookTimeout: 60_000,
        },
      },
      {
        extends: true,
        test: { name: "golden", include: ["tests/golden/**/*.test.ts"] },
      },
    ],
  },
});
