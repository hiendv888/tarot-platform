// Implements: FR-OPS-001, FR-UI-009, FR-HIST-002 — Playwright e2e trên bản build production (`next start`) với
// AI_PROVIDER=fake (không bao giờ gọi OpenAI thật) và DB Docker riêng `tarot_e2e`. Build nằm trong `npm run e2e`
// (scripts/e2e.sh), không nằm trong webServer. Secret session sinh ngẫu nhiên mỗi lần nạp config, không hardcode (R10).
import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3200);
const baseURL = `http://localhost:${port}`;
const databaseUrl = process.env.E2E_DATABASE_URL ?? "postgresql://tarot:tarot@localhost:54329/tarot_e2e";
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  workers: isCI ? 2 : undefined,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  outputDir: "test-results",
  use: {
    baseURL,
    locale: "vi-VN",
    timezoneId: "Asia/Ho_Chi_Minh",
    trace: "on-first-retry",
  },
  projects: [
    { name: "mobile", use: { ...devices["Pixel 7"] } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: `npm run start -- -p ${port}`,
    url: `${baseURL}/api/health`,
    reuseExistingServer: !isCI,
    timeout: 120_000,
    stdout: "ignore",
    stderr: "pipe",
    env: {
      NODE_ENV: "production",
      DATABASE_URL: databaseUrl,
      DIRECT_URL: databaseUrl,
      AI_PROVIDER: "fake",
      ANONYMOUS_SESSION_SECRET: randomBytes(32).toString("hex"),
      APP_URL: baseURL,
    },
  },
});
