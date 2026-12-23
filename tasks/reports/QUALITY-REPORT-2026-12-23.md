# Quality report — 2026-12-23

Scope: `/autopilot --autonomous` toàn dự án · 34 task · Mode: parallel lanes (worktree, 17 subagent) theo
yêu cầu chủ dự án · Nhánh `pipeline/mvp-2026-12-23` · Verdict: **PASS WITH WARNINGS**

## 1. Task

32 DONE · 1 BLOCKED · 1 PENDING (T-033 — deploy production, đang chạy ở bước cuối).

| ID | Trạng thái | Lý do | Cần gì để mở khoá | Ai gỡ |
|---|---|---|---|---|
| T-034 | BLOCKED (P2) | Ý nghĩa theo chủ đề (tình yêu/công việc/tổng quan) cho 78 lá không có nguồn license; LLM tự viết vi phạm R2 | File nội dung đã duyệt hoặc nguồn có license | Chủ dự án |
| T-033 | PENDING | Deploy production sau khi phiên hạ tầng đồng ý merge `main` | Merge `main` + smoke production | Controller + phiên hạ tầng |

## 2. Verify (7 check) — trên commit a77d88b

| Check | Verdict | Chi tiết |
|---|---|---|
| 1 Build | PASS | `next build` (Turbopack): `/`, `/about`, `/privacy`, `/cards`, 78 `/cards/*`, `/reading/new`, `/reading/spread` static; trang riêng PPR/dynamic |
| 2 Lint + typecheck | PASS (WARN audit) | 0 lỗi; `npm audit --omit=dev`: 4 high (`effect`, `mysql2`) đều trong toolchain CLI của `prisma` lúc build, không có đường runtime; fix duy nhất là Prisma 8 (mới RC) |
| 3 Test + coverage | PASS | 954 test (unit 667 · integration 155 · golden 132); lines 97.0%, statements 95.3%, branches 88.1%; mọi module lõi ≥ 95% (ngưỡng 80%) |
| 4 Golden | PASS | safety 113 case (76 crisis/37 safe) · interpretation 14 · follow-up 2 |
| 5 Boundary scan | PASS | 16 pattern, 0 hit; scan secret 0; không `.env` nào trong git; `scan:bundle` 0 hit (chạy trong CI và build Vercel) |
| 6 Traceability | PASS | 0 FR-ID mồ côi; FR không có code: FR-DECK-009 (Could, T-034 BLOCKED) |
| 7 E2E smoke | PASS | Playwright 37 passed, 1 skipped có chủ đích (keyboard trên mobile), mobile + desktop, `AI_PROVIDER=fake`; 0 flaky sau 3 lần lặp |

Ngoài 7 check: Preview Vercel với **OpenAI thật** (`gpt-6.2-sol` luận giải đầu ~21 s, `gpt-6-luna` follow-up ~8 s):
3 lá đúng tập server rút, xem lại không gọi LLM, prompt injection trong follow-up bị từ chối và không lộ system
prompt, lá không đổi; DB Preview: 3 migration, RLS mọi bảng, anon không có quyền; seed 78 lá chạy được từ build
region iad1.

## 3. Review

Chi tiết: `tasks/reports/REVIEW-full-2026-12-23.md`. Ban đầu 3 CRITICAL · 6 MAJOR · 17 MINOR; sau 4 fix lane
+ commit trực tiếp: **0 CRITICAL · 0 MAJOR còn mở**. MINOR còn lại là nợ đã chấp nhận: idempotency cho
`POST /readings` (m1), lưu `response.model` (m6), token TB/reading tính cả attempt lỗi (m9), brute-force
`/admin` (m11 — chủ dự án hoãn Firewall rule), nhãn vị trí lặp trong prompt (m12), disclaimer do AI sinh (m13).

## 4. Golden test

| Capability | Prompt version | Case | Pass |
|---|---|---|---|
| safety | — (tất định) | 113 | 113 |
| interpretation | interpretation-v1 | 14 | 14 |
| follow-up | follow-up-v1 | 2 | 2 |

## 5. Non-negotiable

| Rule | Kiểm bằng |
|---|---|
| R1 | boundary scan (`Math.random`, body cards, update reading_cards) · test 10 000 lần rút · TC07 · TC03 lá giống hệt byte · Preview thật |
| R2 | validator `cards_analysis` + tên lá lạ trong free text · che tên lá reading khác trong history · golden |
| R3 | system prompt + disclaimer cố định (unit + e2e). Không có post-check khẳng định y tế/tài chính — rủi ro còn lại |
| R4 | golden safety 113 case · safety trước limiter/draw/LLM · e2e crisis · bộ từ khoá **chờ chủ dự án duyệt (A7)** |
| R5 | hook guard-secrets-pii · logger allowlist · RLS + revoke anon · xoá cứng (test DB) · noindex · privacy page |
| R6 | claim nguyên tử · giữ chỗ quota · trần user/ngày + toàn hệ thống/ngày · TC02 · không gọi LLM khi xem lại |
| R7 | lỗi provider → FAILED + retry cùng lá · config thiếu → 503 · deck thiếu → 503 |
| R8 | prompt có version, golden + FakeProvider, `ai_requests.prompt_version/model` |
| R9 | repository bắt buộc `userId` · test hai-user mọi endpoint · e2e isolation · boundary scan `prisma.` trong app |
| R10 | config server-only · scan bundle (CI + Vercel) · TLS Supabase xác thực CA |
| R11 | câu hỏi chỉ trong khối data · canary · golden injection · Preview thật từ chối |
| R12 | `ai_requests` ghi trước khi gọi (không mất khi xoá) · log `admin.access`, `session.revoked`, `user.data_deleted` |

Không kiểm được trong lượt này: chất lượng văn bản luận giải ngoài golden (cần người đọc); hành vi khi OpenAI
đổi snapshot model sau alias (m6).

## 6. Rủi ro chấp nhận và việc chủ dự án cần quyết

- Bộ từ khoá khủng hoảng (A7) — có chặn nhầm có chủ đích (vd "uống thuốc ngủ" khi hỏi mất ngủ, "kết thúc tất cả
  với anh ấy", "beats me", "kms"); cần duyệt danh sách + kênh hỗ trợ 115/113/111.
- Bản dịch tiếng Việt 78 lá là nháp (`review_status: draft`) — cần duyệt.
- Firewall rate-limit `/admin` và trần chi tiêu OpenAI: chủ dự án hoãn 2026-12-23. Trong app đã có trần
  2000 lời gọi/ngày toàn hệ thống.
- Model `gpt-6.2-sol` mất ~21 s/luận giải trên Preview — sát `OPENAI_TIMEOUT_MS=30000`; theo dõi latency p95 trên
  `/admin`, cân nhắc tăng timeout hoặc đổi model (A14).
- Supabase Free tự pause sau ~7 ngày không truy cập — cần uptime check `/api/health` hằng ngày hoặc nâng gói.
- 13 giả định `[ASSUMED]` khác ở `specs/OVERVIEW.md §9`.

## 7. Verdict

Phần đã build đủ cho người dùng thật dùng luồng chính (hỏi → rút → luận giải → hỏi tiếp → lịch sử → xoá) với
dữ liệu và chi phí được kiểm soát; còn thiếu đúng ba thứ do chủ dự án quyết: duyệt bộ từ khoá khủng hoảng,
duyệt bản dịch tiếng Việt, và nội dung ý nghĩa theo chủ đề (T-034).
