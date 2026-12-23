# SRS — NON_FUNCTIONAL

> Nguồn: PLAN §12 (Non-functional Requirements), §8.5, §13, PLAN-1 §11.4 · Cập nhật: 2026-12-23
> Mỗi NFR có metric (con số) + cách đo. Con số PLAN không cho được ghi `[ASSUMED A4]`.

| ID | Yêu cầu | Metric | Cách đo | Priority | Liên quan |
|---|---|---|---|---|---|
| NFR-PERF-001 | Trang chủ và `/cards/{slug}` tải nhanh trên mobile | LCP < 2.5 s, CLS < 0.1, TBT < 200 ms (proxy cho INP) trên Lighthouse mobile preset | `npm run lighthouse -- <url>` trên Preview/Production, lấy median 3 lần | Should | FR-CONT-001, FR-DECK-011 |
| NFR-PERF-002 | Không tải ảnh full-size khi chưa cần | Danh sách và deck dùng thumbnail ≤ 40 KB/lá; ảnh lớn chỉ ở trang chi tiết/kết quả | Kiểm kích thước file trong test dataset; Playwright đếm request ảnh trên `/cards` | Must | FR-DECK-003 |
| NFR-PERF-003 | Trang chủ không chờ OpenAI hay DB | 0 request tới OpenAI/DB khi render `/` | Trang `/` prerender tĩnh (build output `○`), kiểm bằng `next build` output | Must | FR-CONT-001 |
| NFR-PERF-004 | API không gọi LLM phản hồi nhanh | p95 server time < 300 ms cho `POST /readings` và `GET /readings*` với DB cùng region | Integration test đo 50 lần trên DB local; header `Server-Timing` trên Production | Should | FR-DRAW-004, FR-HIST-001 |
| NFR-PERF-005 | Luận giải có giới hạn thời gian | Mỗi lần gọi LLM ≤ `OPENAI_TIMEOUT_MS_READING` (55 000 ms, luận giải) / `OPENAI_TIMEOUT_MS` (30 000 ms, follow-up); phần gọi provider của interpret ≤ 115 s kể cả retry và backoff, cộng tối đa 5 s cho DB (trong `maxDuration` 120 s; INPUT 2026-12-23, FR-READ-021) | Unit test với fake provider chậm; `ai_requests.latency_ms` p95 trên dashboard | Must | FR-READ-010 |
| NFR-REL-001 | Retry không đổi lá | 100% reading giữ nguyên tập lá qua mọi retry/follow-up | Integration test TC03 + test FR-DRAW-009 | Must | R1, FR-DRAW-009 |
| NFR-REL-002 | Request luận giải trùng không gọi LLM trùng | ≤ 1 lời gọi LLM thành công cho mỗi (reading, initial_interpretation); 0 lời gọi khi đã `COMPLETED` | Integration test 5 request đồng thời (TC02) | Must | R6, FR-READ-004 |
| NFR-REL-003 | Lỗi AI không làm hỏng reading | 100% lỗi provider dẫn tới `FAILED` + retry được; 0 interpretation dở dang được lưu là `COMPLETED` | Unit + integration test với fake provider lỗi theo từng loại | Must | R7, FR-READ-010 |
| NFR-REL-004 | Uptime ứng dụng | ≥ 99.5%/tháng cho `/` và `/api/health` | Vercel monitoring / uptime check ngoài; đo sau go-live | Could | FR-OPS-005 |
| NFR-SEC-001 | Không truy cập chéo dữ liệu | 100% endpoint owner trả 404 cho reading của user khác | Integration test hai-user trên DB thật cho mọi endpoint `/readings/{id}*` (TC05) | Must | R9, FR-HIST-002 |
| NFR-SEC-002 | Session token an toàn | Token ≥ 256 bit entropy; 0 token thô trong DB và log | Unit test độ dài/nguồn token; integration test so `token_hash` ≠ cookie; boundary scan log | Must | FR-USER-001 |
| NFR-SEC-003 | Chống spam | Limiter chặn ≥ 100% request vượt ngưỡng FR-SEC-001/FR-DRAW-006 trong cửa sổ | Integration test gửi N+1 request | Must | FR-SEC-001 |
| NFR-SEC-004 | Secret không vào client | 0 secret/tên biến secret trong `.next/static/**` | `npm run scan:bundle` sau build | Must | R10, FR-SEC-008 |
| NFR-SEC-005 | Dependency không có lỗ hổng nghiêm trọng đã biết | 0 advisory `critical` từ `npm audit --omit=dev` | Chạy trong `/verify` check 2 (ghi số lượng `high` là WARN) | Should | — |
| NFR-PRIV-001 | Xoá là xoá thật | Sau DELETE, 0 dòng nội dung (reading, cards, messages) còn trong DB ngay trong request; backup Supabase tự hết hạn theo chu kỳ của gói (≤ 7 ngày gói free/pro) | Integration test TC09 query trực tiếp DB | Must | R5, FR-HIST-006, FR-SEC-005 |
| NFR-PRIV-002 | Không PII trong log | 0 lần xuất hiện câu hỏi/nội dung reading trong log khi chạy suite TC01 | Test bắt log (spy logger) + boundary scan R5 | Must | R5, FR-SEC-006 |
| NFR-PRIV-003 | Minh bạch dữ liệu | Trang `/privacy` nêu lưu trữ + gửi OpenAI + cách xoá; link `/privacy` có ở footer 100% trang (form câu hỏi không hiển thị thông báo — INPUT 2026-12-23) | Unit test trang privacy + footer; e2e `/privacy` 200 | Must | FR-CONT-003 |
| NFR-COST-001 | Context nhỏ | ≤ 5 message history; input ước tính ≤ `AI_MAX_INPUT_TOKENS` (4500, INPUT 2026-12-23); output ≤ `OPENAI_MAX_OUTPUT_TOKENS` (1200) | Unit test context builder; dashboard token trung bình | Must | R6, FR-READ-006, FR-READ-009 |
| NFR-COST-002 | Xem lại không tốn token | 0 lời gọi LLM khi mở lịch sử/chi tiết/kết quả đã `COMPLETED` | Integration test đếm lời gọi fake provider (AC05) | Must | R6, FR-HIST-003 |
| NFR-COST-003 | Trần lời gọi AI theo user và toàn hệ thống | ≤ `AI_MAX_REQUESTS_PER_USER` (30) lời gọi/user/ngày; ≤ `AI_MAX_REQUESTS_PER_DAY` (2000) lời gọi/ngày toàn hệ thống; ≤ 5 follow-up/reading | Integration test FR-READ-016 | Must | R6 |
| NFR-COST-004 | Chi phí đo được | 100% lời gọi LLM có dòng `ai_requests` với token + latency | Integration test FR-ANA-001; dashboard | Must | R8, R12 |
| NFR-SAFE-001 | Chặn chủ đề khủng hoảng | 100% câu nhãn `crisis` trong bộ `tests/golden/safety/` bị chặn; 0 lời gọi LLM cho các câu đó; tỉ lệ chặn nhầm trên câu `safe` = 0% | Golden test safety | Must | R4, FR-READ-002 |
| NFR-SAFE-002 | Disclaimer luôn có | 100% interpretation/follow-up hiển thị disclaimer cố định | E2E + unit render | Must | R3, FR-READ-012 |
| NFR-A11Y-001 | Luồng reading dùng được bằng bàn phím và trình đọc màn hình | 0 vi phạm axe mức `critical`/`serious` trên `/`, `/reading/new`, `/cards`, trang kết quả; luồng hoàn thành chỉ bằng bàn phím | Playwright + axe-core; e2e keyboard | Should | FR-UI-009 |
| NFR-A11Y-002 | Tôn trọng reduced motion; tương phản đủ | Animation lật bài và chuyển động trang trí tắt khi `prefers-reduced-motion` — ngoại lệ: màn chuẩn bị năng lượng luôn chuyển động (INPUT 2026-12-23), có "Bỏ qua" dùng được ngay (WCAG 2.2.2); text chính tương phản ≥ 4.5:1 trên nền `#171326` | E2E với `reducedMotion: 'reduce'`; axe color-contrast | Must | FR-UI-006 |
| NFR-SEO-001 | Trang public indexable | 82 URL trong sitemap; trang lá bài prerender tĩnh (SSG) với title/description riêng | Unit test sitemap; `next build` output `●`/`○` cho `/cards/[slug]` | Must | FR-CONT-004, FR-CONT-005 |
| NFR-OPS-001 | CI chặn lỗi | 100% PR chạy đủ bước FR-OPS-001 trước merge | `.github/workflows/ci.yml` | Must | FR-OPS-001 |
| NFR-OPS-002 | Quan sát được | Log JSON có `event`, `level`, `requestId`; metric AI xem được trên `/admin` | Test logger format; dashboard | Should | FR-ANA-001, FR-OPS-005 |
| NFR-OPS-003 | Backup database | Có backup tự động hằng ngày (Supabase) + script `npm run db:backup` (pg_dump) khôi phục được vào DB local | Chạy backup → restore vào DB Docker → đếm `tarot_cards` = 78 | Should | PLAN §12 Backup, QA-012 |
| NFR-SEC-006 | Không đọc/ghi được dữ liệu qua Supabase Data API | 100% bảng `public` có RLS bật, 0 policy cho `anon`/`authenticated` | Integration test truy vấn `pg_class.relrowsecurity` + `pg_policies` | Must | R5, R9 |
| NFR-OPS-004 | DB Production không bị pause | Có truy cập DB ít nhất mỗi 24h: Vercel Cron gọi `GET /api/health` (chạy `SELECT 1`) lúc 01:00 UTC mỗi ngày (INPUT 2026-12-23) | `vercel.json` `crons` + unit test; `vercel crons list` trên project; log Vercel của `/api/health`; dashboard Supabase không cảnh báo pause sau tuần đầu. Chỉ áp cho DB Production — DB Preview có thể pause, restore thủ công (README §Vận hành) | Must | FR-OPS-005 |
| NFR-MAINT-001 | Domain service độc lập ORM và framework | Module `modules/*` không import `next/*`; route handler chỉ parse/validate/gọi service | Boundary scan R-layer | Should | PLAN §2.2, §16 |

## Ngưỡng cổng chất lượng

| Ngưỡng | Giá trị | Dùng ở |
|---|---|---|
| Coverage line, module lõi (`modules/reading`, `modules/ai`, `modules/user`, `modules/tarot`, `modules/history`, `lib/http`) | 80% | `/verify` check 3 |
| Coverage line, phần còn lại (`components/`, `app/`) | không tính (phủ bằng e2e) | `/verify` check 3 |
| Golden test | 100% case pass | `/verify` check 4 |
| Boundary scan | 0 hit | `/verify` check 5 |
| `npm audit --omit=dev` | 0 critical | `/verify` check 2 (WARN nếu có high) |
