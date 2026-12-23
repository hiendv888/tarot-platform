# Review — full (6 trục) — 2026-12-23

Phạm vi: nhánh `pipeline/mvp-2026-12-23` @ dc60dc2 (T-001..T-031). Trục 1–2 do subagent
`spec-compliance-reviewer`, trục 3–5 do `security-privacy-reviewer`, trục 6 + hợp nhất do controller.
Bổ sung: phiên hạ tầng kiểm DB Preview qua Supabase REST (anon key). Sửa lỗi đi qua 4 fix lane (L1–L4)
+ commit trực tiếp; trạng thái từng finding ở cột cuối.

Tổng: **3 CRITICAL · 6 MAJOR · 17 MINOR** (sau khi gộp trùng giữa hai reviewer). Sau fix: **0 CRITICAL · 0 MAJOR còn mở**; MINOR còn lại là nợ đã chấp nhận (m1, m6, m9, m11, m12, m13, một phần m14..m17).

## Spec compliance (trục 1)

83 FR Must: 66 IMPLEMENTED · 10 PARTIAL · 7 UNTESTED · 0 MISSING (trước fix). PARTIAL/UNTESTED chủ yếu là
nhánh UI chưa có e2e (đã phủ bởi T-032: 37 test Playwright) và các finding bên dưới.

## Findings

| # | Mức | Rule | Vị trí | Defect | Kịch bản hỏng | Xử lý |
|---|---|---|---|---|---|---|
| C1 | CRITICAL | R4 | `modules/ai/safety.ts` | Bộ phân loại khủng hoảng bỏ lọt cách nói tự nhiên (thắt cổ, rạch cổ tay, thuốc ngủ/thuốc sâu, nhảy sông, cưỡng bức, bị đánh, "mún chết", tiếng Anh "end it all", "kms"…) và bypass bằng ký tự vô hình/homoglyph/fullwidth | Người đang khủng hoảng nhận một bài luận giải tarot thay vì kênh hỗ trợ | **Đã sửa** dfcf21b (L1): lexicon + chuẩn hoá NFKC/Cf/homoglyph/leet/ghép chữ; golden safety 25 → 113 case (76 crisis, 37 safe) |
| C2 | CRITICAL | R5/R9 | migration init | `_prisma_migrations` không RLS; role `anon`/`authenticated` của Supabase có SELECT/INSERT/UPDATE/DELETE trên mọi bảng `public` (phát hiện qua REST bằng anon key trên Preview) | Ai có anon key xoá/sửa lịch sử migration làm hỏng deploy; nếu RLS bảng nào bị tắt nhầm thì lộ reading | **Đã sửa** 78e9f17: migration `lock_down_supabase_api` (RLS `_prisma_migrations` + REVOKE ALL + default privileges); test mô phỏng role Supabase. Chủ dự án đã **tắt Data API** cả hai project (defense in depth) |
| C3 | CRITICAL | R6/R12 | `modules/analytics/ai-request-tracker.ts`, `tracked-call.ts` | `ai_requests` chỉ insert sau khi provider trả về → xoá reading/user giữa lúc gọi LLM làm insert vi phạm FK, mất bản ghi | Token đã trả tiền nhưng không vào quota/dashboard; lặp lại để vượt quota | **Đã sửa** 036947c (L2): insert `STARTED` trước khi gọi, update theo id sau; migration `ai_request_started` |
| M1 | MAJOR | R6 | `cost-guard.ts`, `lib/http/ip.ts` | Không có trần AI toàn hệ thống; user ẩn danh tạo tự do; IPv6 mỗi địa chỉ một bucket | Kẻ tấn công xoay IPv6 /64 đốt chi phí OpenAI không giới hạn | **Đã sửa** 036947c (L2) + a77d88b (UI): `AI_MAX_REQUESTS_PER_DAY` (2000) → 503 `AI_DAILY_CAP_REACHED`; limiter IPv6 theo /64. Trần chi tiêu phía OpenAI + Firewall: chủ dự án **hoãn** (rủi ro chấp nhận 2026-12-23) |
| M2 | MAJOR | R4 | `app/api/v1/readings/route.ts` | Limiter tạo session (30/giờ/IP) chạy trước safety | Người khủng hoảng sau CGNAT nhận 429 thay vì màn hình hỗ trợ | **Đã sửa** 42b4368 (L3): `assertNotCrisis` trước `ensureSessionUser` |
| M3 | MAJOR | R6 | `components/reading/interpretation-state.ts` | Mở trang reading `FAILED` tự gọi interpret | Mở lại lịch sử khi OpenAI lỗi đốt 3 lần thất bại, reading bị khoá RETRY_LIMIT | **Đã sửa** e0ff0b8 (L4): chỉ tự gọi khi pending/interpreting; FAILED chờ bấm "Thử lại" |
| M4 | MAJOR | R2 | `context-builder.ts`, `output-validator.ts` | History của reading khác mang tên lá khác vào prompt; free text output không kiểm tên lá lạ | Người dùng thấy luận giải nhắc lá họ không rút | **Đã sửa** da0ac26 (L3): che tên lá ngoài reading trong history; validator loại output nhắc lá lạ (golden 2 case mới) |
| M5 | MAJOR | R4 | `follow-up-chat.tsx` | Follow-up khủng hoảng vẫn hiện lá + luận giải (FR-UI-011) | Màn hình hỗ trợ lẫn trong nội dung bói | **Đã sửa** b828c79 (L4) |
| M6 | MAJOR | — | `modules/tarot/seed.ts` | Seed 78 upsert trong batch transaction 5 s; build Vercel ở iad1 (RTT ~200 ms) timeout | Build Preview/Production fail | **Đã sửa** 6ecfed5: fast path theo content_version + interactive tx 120 s; kiểm trên Vercel |
| m1 | MINOR | R1 | `spread-flow.tsx` | "Thử lại" sau lỗi mạng ở bước tạo reading có thể tạo reading thứ hai | Lịch sử có 2 reading cùng câu hỏi; reading đầu vẫn bất biến | **Chấp nhận**, ghi nợ: cần idempotency key cho `POST /readings` (đổi schema) |
| m2 | MINOR | — | `spread-flow.tsx` | Lật xong không tự chuyển trang | Đóng tab → reading PENDING mãi | **Đã sửa** b145eea (L4) |
| m3 | MINOR | — | `use-reduced-motion.ts` | Preference `reduceMotion` là code chết | PATCH preferences không có tác dụng | **Đã sửa** 8e0abe1 (L4): toggle + PATCH |
| m4 | MINOR | R5 | `ai_requests.idempotency_key` | Key giữ id reading đã xoá; nhận text tự do | Dấu vết reading sau khi xoá | **Đã sửa** 09e17ea (L3) |
| m5 | MINOR | R10 | CI, `vercel-build.sh` | `scan:bundle` không chạy tự động | Secret vào bundle mà CI xanh | **Đã sửa** dca5091, fa96147 |
| m6 | MINOR | R8/R12 | `openai-provider.ts` | Lưu alias model, không lưu `response.model` | Không truy được đổi snapshot model | **Chấp nhận**, ghi nợ (cần cột mới) |
| m7 | MINOR | R6 | `cost-guard.ts` | Quota ngày đếm rồi gọi (TOCTOU) | 20 interpret song song vượt quota | **Đã sửa** 036947c (L2): giữ chỗ nguyên tử (insert rồi đếm, vượt thì xoá dòng của mình) |
| m8 | MINOR | R5 | `lib/i18n/*`, `pages.ts` | Thông báo "lưu trên trình duyệt" sai; privacy chưa nêu gửi ngữ cảnh 5 tin cũ tới OpenAI | Người dùng hiểu sai về dữ liệu | **Đã sửa** a66ce36, b3f6621, ee4e08b |
| m9 | MINOR | — | `metrics.ts` | Token TB/reading bỏ token attempt lỗi | Dashboard báo thấp chi phí | **Chấp nhận**, ghi nợ |
| m10 | MINOR | R5 | `interpretation-service.ts`, `follow-up-service.ts` | Log `*.crisis_blocked` gắn readingId/userId | Ghép log + IP suy ra người hỏi về tự hại | **Đã sửa** 036947c (L2) |
| m11 | MINOR | — | `proxy.ts` | Basic auth admin không chống brute-force | Đoán mật khẩu yếu → xem số liệu tổng hợp (không có nội dung user) | **Chấp nhận** — chủ dự án hoãn Firewall rule 2026-12-23 |
| m12 | MINOR | — | `modules/ai/prompts/interpretation.prompt.ts` | Nhãn vị trí chép lại ngoài `SPREAD_CONFIG` | Đổi nhãn một chỗ, prompt lệch | **Chấp nhận**, ghi nợ |
| m13 | MINOR | — | `components/reading/reading-view.tsx` | Hiện thêm disclaimer do AI sinh cạnh câu cố định | Text LLM không kiểm hiển thị nổi bật | **Chấp nhận** (disclaimer cố định luôn có) |
| m14..m17 | MINOR | — | test | Một số Given/When/Then chỉ phủ gián tiếp (FR-USER-003, FR-HIST-005 6 message, FR-SEC-006 log khi interpret, FR-DECK-011 HTTP 404) | — | Phủ thêm bởi e2e T-032 (404 UI, isolation, identity); còn lại ghi nợ |

## Non-negotiable (trục 2) — sau fix

R1 giữ (draw CSPRNG, không update `reading_cards`, retry/follow-up cùng lá — kiểm cả trên Preview với OpenAI
thật) · R2 giữ sau M4 · R3 giữ theo spec (không có post-check khẳng định y tế/tài chính — rủi ro còn lại) ·
R4 giữ sau C1, M2, M5 (bộ từ khoá chờ chủ dự án duyệt — A7) · R5 giữ sau C2, m4, m8, m10 · R6 giữ sau C3,
M1, M3, m7 · R7 giữ · R8 giữ (m6 ghi nợ) · R9 giữ (test hai-user mọi endpoint + e2e isolation) · R10 giữ
(scan bundle CI + Vercel) · R11 giữ (Preview: prompt injection bị từ chối, không lộ system prompt) · R12
giữ sau C3.

## Trục 6 — chất lượng code và web

Ranh giới module theo DESIGN §1 được boundary scan khoá (0 hit 16 pattern); `modules/*` không import
`next/*`; trang public static/SSG đúng chiến lược (route table); a11y: axe 0 critical/serious trên 5 trang,
luồng bàn phím (e2e). Chuỗi hiển thị nằm trong `lib/i18n/*`.
