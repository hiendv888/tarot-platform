# Tarot Platform

Website tarot: đặt câu hỏi → chọn trải bài → rút bài → diễn giải → lưu lịch sử.

Website tarot tiếng Việt, miễn phí, không đăng nhập: chuẩn bị năng lượng → đặt câu hỏi → server rút bài
(CSPRNG) → AI (OpenAI) luận giải có cấu trúc → hỏi tiếp → lịch sử theo trình duyệt. Stack: Next.js 16.5 +
Tailwind 4, Prisma 7 + Supabase PostgreSQL, OpenAI Responses API, Vercel (sin1). Spec: `specs/`, backlog:
`tasks/BACKLOG.md`.

## Bắt đầu

1. Đặt tài liệu yêu cầu vào `docs/` (PDF, DOCX, Markdown) — hoặc gửi yêu cầu trong hội thoại với Claude.
2. Chạy `/specify` — Claude hỏi làm rõ, chốt non-negotiable, sinh SRS trong `specs/`.
3. `/plan` → `specs/DESIGN.md`, chốt stack. `/tasks` → `tasks/BACKLOG.md`.
4. `/pipeline` (hoặc `/implement` từng task) → code + verify + review + báo cáo.

`/autopilot` chạy cả tuyến với hai điểm dừng cho người quyết. Phiên bị đứt thì `/resume`.

## Cấu trúc

```
docs/      nguồn yêu cầu (read-only với Claude)
specs/     SRS + DESIGN — nguồn chân lý cho code
tasks/     BACKLOG.md, task file T-NNN, báo cáo chất lượng
.claude/   skills, hooks, agents, workflows — xem .claude/README.md
CLAUDE.md  định hướng cho Claude: nguyên tắc, convention, vòng đời
```

## Chạy local

```bash
npm ci                       # kèm prisma generate
cp .env.example .env.local   # điền ANONYMOUS_SESSION_SECRET (openssl rand -hex 32)
npm run db:up                # PostgreSQL Docker cổng 54329 (+ DB tarot_test, tarot_e2e)
DIRECT_URL=postgresql://tarot:tarot@localhost:54329/tarot npm run db:setup   # migrate + seed 78 lá
npm run dev                  # http://localhost:3000, AI_PROVIDER=fake khi không có key
```

Lệnh chuẩn (build, test, golden, e2e, …): `specs/TECHNICAL.md §Lệnh chuẩn`. Crawler dữ liệu lá bài:
`npm run crawler:setup && crawler/.venv/bin/python crawler/main.py --mode all` (chỉ chạy local, không chạy
trên Vercel).

## Deploy

| Môi trường | Kích hoạt | DB | AI |
|---|---|---|---|
| Preview | push branch bất kỳ ≠ `main` | Supabase `tarot-platform-preview` (chung mọi branch) | OpenAI thật |
| Production | merge/push `main` | Supabase `tarot-platform-prod` | OpenAI thật |

- Quy trình: branch → PR vào `main` (CI: lint, typecheck, unit, integration, golden, build, e2e) → Preview
  để review → merge `main` = deploy Production.
- Build trên Vercel chạy `npm run vercel-build`: `prisma migrate deploy` (không reset/`db push`) + seed deck
  idempotent vào DB của môi trường đó, rồi `next build`. Lỗi migrate/seed làm build fail. Migration viết
  theo kiểu expand/contract vì migrate chạy trước khi bản mới nhận traffic.
- Biến môi trường (đặt trên Vercel, không commit): DB do Supabase integration quản lý (`POSTGRES_PRISMA_URL`
  runtime, `POSTGRES_URL_NON_POOLING` migration) + `DATABASE_CA_CERT`; `ANONYMOUS_SESSION_SECRET`;
  `AI_PROVIDER`, `OPENAI_API_KEY`, `OPENAI_MODEL_READING`, `OPENAI_MODEL_FOLLOWUP`, `OPENAI_MODEL`;
  `AI_PRICING_JSON`; `ADMIN_USERNAME`/`ADMIN_PASSWORD` (chỉ Production). Danh sách đầy đủ: `.env.example`.

## Vận hành

- Smoke sau deploy: `npm run smoke -- https://<domain>` (trang public, health, tạo/xem/xoá reading; không gọi AI).
  Preview có deployment protection: dùng `vercel curl <path> --deployment <url>`.
- Health: `GET /api/health` → `{status, db, deck, ai}`. Supabase Free tự pause sau ~7 ngày không truy cập —
  Vercel Cron (`vercel.json` `crons`) gọi `/api/health` lúc 01:00 UTC (08:00 giờ VN) mỗi ngày; kiểm bằng
  `vercel crons list`, chạy thử bằng `vercel crons run /api/health`. Gói Hobby chạy 1 lần/ngày, có thể lệch trong
  khung giờ đó.
  - Cron **chỉ chạy trên Production** → chỉ giữ `tarot-platform-prod` thức. DB `tarot-platform-preview`
    (Preview + Development) vẫn tự pause sau ~7 ngày không có build Preview hay chạy local; khi đó build Preview
    lỗi ở `prisma migrate deploy` (lỗi kết nối) — **không phải bug code**. Xử lý: Vercel → Integrations →
    Supabase → `tarot-platform-preview` → Restore project, rồi redeploy.
  - Data API đã tắt nên `SELECT 1` qua pooler của cron là tín hiệu hoạt động duy nhất; sau tuần đầu (khoảng
    2026-12-30) mở dashboard Supabase kiểm `tarot-platform-prod` không có cảnh báo pause.
- Chi phí AI: `/admin` (Basic auth) — token, latency p95, tỉ lệ lỗi, chi phí ước tính theo `AI_PRICING_JSON`.
- Backup: `DIRECT_URL=... npm run db:backup` (pg_dump custom format vào `backups/`, đã gitignore); khôi phục thử
  bằng `pg_restore` vào DB Docker local. Không chạy backup trong lúc deploy Production: migration đổi constraint
  (vd. `20261223120000_deep_spreads`) giữ ACCESS EXCLUSIVE trên bảng và sẽ xếp hàng sau pg_dump, kéo theo mọi
  request tới bảng đó.
- Rollback chỉ đi tiến: migration không có bản down. Sau khi Production đã có reading spread chuyên sâu (5–10 lá),
  instant rollback về bản trước `feat/deep-spreads` làm UI cũ không đọc được các reading đó (parser cũ từ chối
  `spread_type` lạ). Sự cố sau deploy ⇒ sửa và deploy bản mới (sự cố chi phí AI: hạ `AI_MAX_REQUESTS_PER_DAY`), không rollback lùi
  qua mốc này.
- Lighthouse (NFR-PERF-001): `npx lighthouse https://<domain> --preset=perf --form-factor=mobile`.

