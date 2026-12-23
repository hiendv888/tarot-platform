#!/usr/bin/env bash
# Implements: FR-OPS-003
# Build trên Vercel: áp migration (chỉ `migrate deploy` — không reset/db push) + seed deck idempotent vào DB
# của đúng môi trường (Production/Preview do Supabase integration cấp), rồi `next build`.
# Lỗi migrate/seed làm build fail: không deploy code mới lên schema cũ.
set -euo pipefail

if [ -n "${VERCEL_ENV:-}" ]; then
  if [ -z "${DIRECT_URL:-${POSTGRES_URL_NON_POOLING:-}}" ]; then
    echo "vercel-build: thiếu DIRECT_URL/POSTGRES_URL_NON_POOLING cho môi trường ${VERCEL_ENV}" >&2
    exit 1
  fi
  echo "vercel-build: prisma migrate deploy (${VERCEL_ENV})"
  npx prisma migrate deploy
  echo "vercel-build: seed deck"
  npx tsx prisma/seed.ts
else
  echo "vercel-build: không phải Vercel — bỏ qua migrate/seed"
fi

npx next build

# R10: bundle client không được chứa tên/giá trị secret của môi trường build (FR-SEC-008).
node scripts/scan-bundle.mjs .next/static
