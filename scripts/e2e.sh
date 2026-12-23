#!/usr/bin/env bash
# Implements: FR-OPS-001, FR-UI-009, FR-HIST-002
# `npm run e2e`: áp migration + seed deck vào DB e2e riêng, build production, rồi chạy Playwright
# (playwright.config.ts khởi động `next start` với AI_PROVIDER=fake — không bao giờ gọi OpenAI thật).
# `npm run e2e -- --project=desktop` chuyển tham số thẳng cho `playwright test`.
# DB mặc định: Docker `tarot_e2e` (`npm run db:up`); CI đặt E2E_DATABASE_URL trỏ tới service Postgres của job.
set -euo pipefail

E2E_DATABASE_URL="${E2E_DATABASE_URL:-postgresql://tarot:tarot@localhost:54329/tarot_e2e}"
E2E_PORT="${E2E_PORT:-3200}"
export E2E_DATABASE_URL E2E_PORT
export DATABASE_URL="$E2E_DATABASE_URL"
export DIRECT_URL="$E2E_DATABASE_URL"
export AI_PROVIDER=fake
export APP_URL="http://localhost:${E2E_PORT}"

# Build cần một secret hợp lệ để config parse được; server e2e dùng secret riêng do playwright.config.ts sinh.
if [ -z "${ANONYMOUS_SESSION_SECRET:-}" ]; then
  ANONYMOUS_SESSION_SECRET="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))')"
  export ANONYMOUS_SESSION_SECRET
fi

echo "e2e: prisma migrate deploy"
npx prisma migrate deploy
echo "e2e: seed deck"
npx tsx prisma/seed.ts
echo "e2e: next build"
npx next build
echo "e2e: playwright test"
npx playwright test "$@"
