# SRS — TECHNICAL

> Nguồn: PLAN §2.2 "Technology Stack – Chốt sử dụng", §14 (PLAN-1) "Các quyết định kiến trúc tôi
> khuyến nghị chốt", §11 CI/CD · trạng thái repo 2026-12-23 · Cập nhật: 2026-12-23.
> Stack đã được nguồn chốt, không còn hạng mục chờ quyết định. Lý do chi tiết và phương án loại ở
> `specs/DESIGN.md`.

## 1. Lựa chọn công nghệ

| Hạng mục | Lựa chọn | Lý do | Phương án đã loại |
|---|---|---|---|
| Frontend | Next.js 16.5.3 App Router (Cache Components bật), React 19.3, TypeScript strict, Tailwind CSS 4.3, Motion 15 | PLAN §2.2; skeleton đã deploy; SSG cho trang lá bài (SEO) | SPA thuần (mất SEO), shadcn CLI [ASSUMED A10] |
| Backend/API | Next.js Route Handlers `/api/v1/*`, domain service trong `modules/*` | PLAN §2.2 "Không cần backend riêng", Modular monolith §16 | Backend tách riêng (NestJS) — quá tải cho MVP |
| Database | PostgreSQL 16 (Supabase managed ở Preview/Production, Docker ở local/CI) | PLAN §2.2 | MongoDB, SQLite (không chạy được serverless nhiều instance) |
| ORM | Prisma 7.10 (`prisma-client` generator + `@prisma/adapter-pg`) | PLAN §14 "ORM: Prisma" | Drizzle (PLAN-1 nêu như phương án, §14 chốt Prisma) |
| Validation | Zod 4 | PLAN §2.2 | — |
| Cache/queue | Không có. Catalog 78 lá nạp từ JSON vào bộ nhớ process; rate limit lưu trong PostgreSQL | PLAN §2.2 "Không cần Redis, vector database, message broker" | Redis/Upstash — ngoài kiến trúc đã duyệt |
| LLM provider + model | OpenAI qua SDK `openai` 7.x, Responses API + Structured Outputs; model theo bước từ `OPENAI_MODEL_READING` / `OPENAI_MODEL_FOLLOWUP` (fallback `OPENAI_MODEL`) | PLAN §5.2 (PLAN-1), §8.1–8.2 | Chat Completions (PLAN khuyên Responses cho dự án mới) |
| Thanh toán | Không áp dụng | Định hướng `free`, PLAN F15 | — |
| Auth | Session ẩn danh: token 256 bit trong cookie HttpOnly, DB lưu HMAC-SHA256; admin = Basic auth qua env | PLAN §5; [ASSUMED A5] | NextAuth (không có đăng nhập ở MVP) |
| Hosting/deploy | Vercel (region `sin1`), GitHub `hiendv888/tarot-platform`, GitHub Actions CI | PLAN §2.3, §11; hạ tầng đã dựng | — |
| Crawler | Python 3.12 + `httpx` + `beautifulsoup4` + `Pillow`, chạy local trong venv `crawler/.venv` | PLAN §14 "Crawler: Python, chạy độc lập" | Crawler trong Vercel function (PLAN §6.2 cấm) |
| Test | Vitest 5 (unit, integration, golden), Playwright 1.66 + axe-core (e2e), pytest (crawler) | PLAN §2.2 "Vitest + Playwright" | Jest |
| Runtime | Node.js 22 LTS (`engines.node = 22.x`) | PLAN §2.2 "Node.js LTS"; Vercel project | — |

## 2. Cấu trúc thư mục

```
tarot-platform/
├── app/                       # Next.js routes — chỉ UI + route handler mỏng
│   ├── (public)/ page.tsx, about/, privacy/, cards/, cards/[slug]/
│   ├── reading/ new/, spread/, result/[id]/
│   ├── history/, history/[id]/
│   ├── admin/
│   ├── api/v1/ session/, users/me/, tarot/cards/, readings/, readings/daily/, readings/[id]/{interpret,follow-up,messages}/, admin/metrics/
│   ├── api/health/
│   └── sitemap.ts, robots.ts
├── components/  ui/ layout/ tarot/ reading/ history/
├── modules/                   # domain — không import next/*
│   ├── user/                  # USER: session, identity, preferences
│   ├── tarot/                 # DECK: catalog, dataset loader, Vietnamese layer
│   ├── reading/               # DRAW: spread config, draw engine, reading service
│   ├── history/               # HIST: query, delete, conversation messages
│   ├── ai/                    # READ: provider, prompts/, context builder, safety, interpretation, follow-up
│   ├── analytics/             # ANA: ai request tracking, metrics
│   └── security/              # SEC: rate limiter, csrf/origin check
├── lib/                       # config (env), db (prisma client), http (envelope, handler), log, crypto
├── prisma/  schema.prisma, migrations/, seed.ts
├── data/tarot/  cards/{major,wands,cups,swords,pentacles}/*.json, i18n/vi.json, manifest.json, schema.json
├── public/tarot/cards/  {slug}.webp, thumbs/{slug}.webp
├── crawler/  main.py, sources/, extract.py, normalize.py, validate.py, export.py, tests/
├── tests/  unit/, integration/, golden/, e2e/, helpers/
├── scripts/  smoke.ts, scan-bundle.mjs, db-backup.sh
└── docker-compose.yml
```

## Lệnh chuẩn

Nguồn duy nhất cho mọi skill. Đổi lệnh thì đổi ở đây, không sửa skill. Lệnh chạy từ repo root.
Integration/e2e cần PostgreSQL: `npm run db:up` (Docker) trước.

| Tên | Lệnh | Ghi chú |
|---|---|---|
| install | `npm ci` | kèm `prisma generate` qua `postinstall` |
| dev | `npm run dev` | chạy local; cần `.env.local` (copy `.env.example`) |
| build | `npm run build` | `/verify` check 1 |
| typecheck | `npm run typecheck` | `/verify` check 2 |
| lint | `npm run lint` | `/verify` check 2 |
| test | `npm test` | unit, chạy offline, không DB — `/verify` check 3 |
| test-integration | `npm run test:integration` | DB thật (`TEST_DATABASE_URL`, mặc định Docker cổng 54329) — `/verify` check 3 |
| coverage | `npm run coverage` | unit + integration, báo cáo `coverage/` |
| golden | `npm run test:golden` | golden test diễn giải + safety — `/verify` check 4 |
| e2e | `npm run e2e` | Playwright, `AI_PROVIDER=fake`, DB Docker — `/verify` check 7 |
| migrate | `npm run db:migrate` | `prisma migrate dev` ở local; production dùng `npm run db:deploy` |
| seed | `npm run db:seed` | upsert 78 lá idempotent |
| crawler-test | `npm run crawler:test` | pytest cho crawler (venv `crawler/.venv`) |
| scan-bundle | `npm run scan:bundle` | quét `.next/static` tìm secret sau build |
| smoke | `npm run smoke -- <url>` | smoke test trên URL đã deploy |
| test-one | `npx vitest run --project <unit\|integration\|golden> -t "<pattern>"` | chạy test theo tên — dùng trong `/implement` |

## Golden test

Đường dẫn fixture: `tests/golden/<capability>/<case>/`, capability ∈ `interpretation`, `follow-up`,
`safety`.

- `interpretation`, `follow-up`: `input.json` (spread, lá đã rút kèm snapshot, câu hỏi đã redact,
  history, locale `vi`), `llm-response.json` (output dựng tay theo FR cho `FakeProvider`, hoặc `null`
  khi case kiểm rằng provider không được gọi), `expected.json` (assertion: trạng thái, error_code, khối
  prompt bắt buộc, không chứa chuỗi cấm, số lời gọi provider), `meta.json` (`prompt_version`, `model`,
  nguồn FR).
- `safety`: `input.json` (`text`), `expected.json` (`label`: `crisis`|`safe`, `category`), `meta.json`.

Golden test không gọi LLM thật. `expected.json` viết từ FR, không chép từ output của code.

## 3. Data model (mức SRS)

Thực thể: `users` 1–n `user_sessions`; `users` 1–n `readings`; `readings` 1–n `reading_cards` n–1
`tarot_cards`; `readings` 1–n `conversation_messages` (n–1 `users`); `readings` 1–n `ai_requests`;
`rate_limit_hits` (key, window). `ai_requests` có `quota_units` (SMALLINT, mặc định 1, CHECK 1–4): số lượt quota
attempt chiếm — luận giải spread 7–10 lá = 2, còn lại 1; quota user và trần ngày toàn hệ thống tính `SUM(quota_units)`
(FR-READ-016, migration `20261223130000_ai_quota_units`). Chi tiết schema, index, constraint ở `specs/DESIGN.md §2`.

## 4. Tích hợp bên ngoài

| Hệ thống | Mục đích | Contract/tài liệu | Sandbox/credential |
|---|---|---|---|
| OpenAI API | Luận giải + follow-up | Responses API `POST /v1/responses`, `text.format: json_schema` | `OPENAI_API_KEY` có ở Production + Preview (dùng chung key, 2026-12-23), không có ở Development; `AI_PROVIDER`: Production/Preview `openai`, Development `fake`, CI `fake` (golden/e2e không gọi OpenAI); `OPENAI_MODEL_READING=gpt-6.2-sol` (luận giải đầu), `OPENAI_MODEL_FOLLOWUP=gpt-6-luna` (follow-up), `OPENAI_MODEL=gpt-6-luna` fallback — cả 3 môi trường (INPUT 2026-12-23) |
| Supabase PostgreSQL | DB Preview/Production | Postgres connection string pooled (pgBouncer, 6543) + direct (5432) | Do session hạ tầng cấp qua Vercel Marketplace; `DATABASE_URL` (pooled), `DIRECT_URL` (direct) |
| Vercel | Hosting, env, Git deploy | `vercel.json`, Git integration | Project `hiendv888s-projects/tarot-platform`, đã nối GitHub |
| GitHub Actions | CI | `.github/workflows/ci.yml`, actions pin SHA | — |
| Project Gutenberg | Văn bản Waite 1911 (crawler) | eBook #43548, plain text UTF-8 | Không cần; public domain |
| Wikimedia Commons | Ảnh RWS 1909 (crawler) | MediaWiki API `imageinfo` | Không cần; public domain, ghi license từng file |

## 5. Môi trường

| Môi trường | URL | Ghi chú |
|---|---|---|
| Local | http://localhost:3000 | Docker Postgres `localhost:54329`; `AI_PROVIDER=fake` mặc định khi không có key |
| CI | — | Postgres service container; `AI_PROVIDER=fake` |
| Preview | `*.vercel.app` theo branch | DB Supabase preview riêng (dùng chung mọi branch); gọi OpenAI thật; `/admin` 404 (không có `ADMIN_*`); `APP_URL` lấy từ `VERCEL_BRANCH_URL`/`VERCEL_URL` |
| Production | https://tarot-platform-blush.vercel.app | Region `sin1`; DB Supabase production; push `main` = deploy; `/admin` bật (`ADMIN_USERNAME`/`ADMIN_PASSWORD`) |
