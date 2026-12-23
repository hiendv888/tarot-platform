// Implements: FR-OPS-004 — áp migration vào DB test trước khi chạy project integration.
import { execSync } from "node:child_process";

export default function setup(): void {
  const url = process.env.TEST_DATABASE_URL ?? "postgresql://tarot:tarot@localhost:54329/tarot_test";
  execSync("npx prisma migrate deploy", {
    stdio: "pipe",
    env: { ...process.env, DIRECT_URL: url, DATABASE_URL: url },
  });
}
