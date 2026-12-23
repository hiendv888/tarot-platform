// Implements: FR-OPS-004 — áp migration vào DB test trước khi chạy project integration.
import { execSync } from "node:child_process";

export default async function setup(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL ?? "postgresql://tarot:tarot@localhost:54329/tarot_test";
  // Mô phỏng role API của Supabase (anon/authenticated) có quyền mặc định trên schema public,
  // để migration revoke + RLS được kiểm như trên Supabase thật (NFR-SEC-006).
  execSync(`npx tsx tests/helpers/supabase-roles.mts`, { stdio: "pipe", env: { ...process.env, ROLE_DB_URL: url } });
  execSync("npx prisma migrate deploy", {
    stdio: "pipe",
    env: { ...process.env, DIRECT_URL: url, DATABASE_URL: url },
  });
  // Deck là FK của reading_cards — seed một lần cho mọi test integration (FR-DECK-007).
  execSync("npx tsx prisma/seed.ts", { stdio: "pipe", env: { ...process.env, DIRECT_URL: url, DATABASE_URL: url } });
}
