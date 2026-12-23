# SRS — BOUNDARIES

> Non-negotiable đã chốt thành rule hành vi. Muốn thêm ngoại lệ: sửa file này kèm lý do và người
> duyệt, không nới hook, không thêm path vào danh sách loại trừ của boundary scan.
> Trạng thái chốt: R1–R12 theo `CLAUDE.md`, R6 và R12 điều chỉnh cho sản phẩm miễn phí [ASSUMED A1].

## 1. Non-negotiable → rule

| R | NEVER | ALWAYS | ASK (dừng hỏi chủ dự án) | Kiểm bằng |
|---|---|---|---|---|
| R1 Server rút bài | Nhận lá/chiều từ client; dùng `Math.random` ở server; rút lại lá khi retry/follow-up; update `reading_cards` | Rút bằng `node:crypto.randomInt` trong `modules/reading/draw-engine.ts`; persist reading + cards trong một transaction trước khi trả lá | Thêm spread mới hoặc đổi xác suất lá ngược | Boundary scan R1 · test FR-DRAW-002/003/009 · review |
| R2 LLM chỉ diễn giải | Để LLM chọn/đổi lá; gửi lá ngoài reading; để LLM lúc runtime ghi/sửa dataset; nạp lớp LLM soạn (core, topics) vào grounding khi `review_status` ngoài {`llm-reviewed`, `approved`}, lệch `deck_content_version`, hoặc field chưa qua cổng tất định; nhắc giá/khuyến mại | Grounding bằng snapshot deck content có version; kiểm `cards_analysis` khớp lá đã rút; nội dung lá do LLM soạn offline (ngoại lệ dưới bảng) có provenance, reviewer LLM tách riêng, cổng tất định FR-DECK-013 | Dùng nội dung lá chưa có nguồn/license hoặc chưa qua quy trình FR-DECK-013 | Test FR-READ-005/008, FR-DECK-009/013/014 · golden · review |
| R3 Không thay chuyên gia | Khẳng định chắc chắn tương lai, chẩn đoán bệnh, kết luận pháp lý/đầu tư; tiên đoán cái chết | System prompt cấm rõ; disclaimer cố định trên UI cạnh mọi kết quả | Đổi câu disclaimer | Golden interpretation · test FR-READ-012 · review |
| R4 Khủng hoảng dừng reading | Gọi LLM hoặc rút bài cho câu hỏi khủng hoảng; dựa vào LLM tự từ chối | Bộ phân loại tất định chạy trước rút bài, trước interpret và trước follow-up; hiển thị kênh hỗ trợ | Đổi bộ từ khoá, nhãn, kênh hỗ trợ (A7 chờ duyệt) | Golden safety · test FR-DRAW-007, FR-READ-003 |
| R5 Reading nhạy cảm | Log câu hỏi/kết quả/message; đưa câu hỏi vào URL query, analytics, admin; soft delete; bảng `public` không bật RLS (Supabase REST đọc được bằng anon key) | Chỉ owner xem; xoá cứng; `noindex` trang riêng; thông báo dữ liệu gửi OpenAI; `ENABLE ROW LEVEL SECURITY` cho mọi bảng | Thêm tính năng chia sẻ công khai | Hook `guard-secrets-pii` · boundary scan R5 · test FR-HIST-006, FR-SEC-005 |
| R6 Chi phí AI do server quyết | Gọi LLM khi reading đã `COMPLETED`; gọi trùng cho cùng idempotency key; gọi khi xem lịch sử; bỏ quota | Claim nguyên tử `PENDING/FAILED → INTERPRETING`; idempotency key cho follow-up; quota user/ngày; trần token in/out | Nới quota/trần token mặc định | Test FR-READ-004/015/016 · review |
| R7 Fail closed | Trả nội dung cắt cụt như hoàn chỉnh; `catch {}` rỗng; diễn giải khi thiếu deck content; chạy với secret mặc định | Lỗi → `FAILED` + `error_code`, retry trên cùng lá; config thiếu → 503 | — | Boundary scan R7 · test FR-READ-010/019, FR-OPS-002 |
| R8 Prompt versioned + golden | Chuỗi prompt inline trong service; gọi LLM thật trong test | Prompt ở `modules/ai/prompts/*` có `PROMPT_VERSION`; reading + ai_requests lưu `prompt_version` + `model`; golden fixture + `FakeProvider` | Đổi model mặc định ở môi trường thật | Golden test · boundary scan R8 |
| R9 Owner ở server | Nhận `userId` từ client; route handler truy vấn Prisma trực tiếp; query reading không kèm `userId` | Mọi truy vấn reading/message qua repository nhận `userId` từ session; 404 đồng nhất | — | Boundary scan R9 · test hai-user FR-HIST-002 |
| R10 Secret | Hardcode key; log secret/token/cookie; secret có tiền tố `NEXT_PUBLIC_`; trả config ra API | Đọc qua `lib/config` (`server-only`); quét bundle sau build | Thêm secret mới vào client | Hook · boundary scan R10 · `npm run scan:bundle` |
| R11 Câu hỏi là data | Nối câu hỏi vào system/instructions; render AI output bằng HTML | Câu hỏi + history trong khối delimiter; canary chống lộ system prompt; render text thuần | — | Boundary scan R11 · golden prompt-injection |
| R12 Audit | Đổi prompt/model không để lại dấu vết; truy cập admin không log | `ai_requests` lưu prompt_version, model, actor (user_id/hệ thống); log `admin.access`, `session.revoked`, `user.data_deleted` (không PII) | — | Test FR-ANA-001, FR-ADM-004 · review |

Ngoại lệ R2 — nội dung lá do LLM soạn. Người duyệt: chủ dự án, INPUT 2026-12-23. Lý do: Waite 1910 quá cổ
cho grounding và không có nguồn có license cho nghĩa hiện đại lẫn nội dung theo chủ đề; chủ dự án chấp
nhận nội dung LLM soạn offline, LLM khác duyệt, dùng cho MVP và duyệt lại sau. Phạm vi: chỉ
`data/tarot/interpretations/core.json` và `topics.json`, chỉ qua quy trình FR-DECK-013. Nguyên văn Waite
vẫn giữ trong dataset làm fallback và trích dẫn nguồn.

## Boundary scan

`/verify` check 5 chạy từng dòng bằng `grep -rnE '<pattern>' <phạm vi>` rồi bỏ các dòng thuộc loại
trừ. Bất kỳ hit nào = FAIL. Pattern theo stack Next.js + Prisma + TypeScript.

| Rule | Pattern (grep -E) | Phạm vi | Loại trừ | Lý do |
|---|---|---|---|---|
| R1 | `Math\.random\(` | `modules lib app/api` | — | CSPRNG bắt buộc cho rút bài và token |
| R1 | `body\.(cards\|card_ids\|cardIds\|orientation)` | `app/api modules` | — | Lá bài không đến từ client |
| R1 | `readingCard\.(update\|updateMany\|upsert)\(` | `modules lib app` | — | reading_cards immutable |
| R2/R8 | `from ['"]openai['"]` | `app components lib modules` | `modules/ai/providers/openai-provider.ts` | Chỉ một adapter gọi OpenAI |
| R5 | `(console\|logger\|log)\.(log\|info\|warn\|error\|debug)\([^)]*\b(question\|context\|content\|token\|cookie\|password\|apiKey\|interpretation)\b` | `app modules lib components` | — | Không log nội dung reading/secret |
| R5 | `searchParams[^\n]*question` | `app components` | — | Câu hỏi không đi qua URL |
| R7 | `catch\s*(\([^)]*\))?\s*\{\s*\}` | `app modules lib components` | — | Không nuốt lỗi |
| R8 | `(instructions\|systemPrompt)\s*[:=]\s*[`'"]` | `modules/ai/*.ts lib app` | `modules/ai/prompts/` | Prompt chỉ nằm trong file prompt có version |
| R9 | `\bprisma\.` | `app` | — | Route handler không truy vấn DB trực tiếp |
| R9 | `(userId\|user_id)\s*[:=]\s*(body\|params\|query\|searchParams\|input)\b` | `app modules` | — | userId chỉ lấy từ session |
| R10 | `NEXT_PUBLIC_[A-Z_]*(KEY\|SECRET\|TOKEN\|PASSWORD)` | `. (trừ node_modules .next .git)` | — | Secret không vào client bundle |
| R10 | `sk-[A-Za-z0-9_-]{20,}` | `app components lib modules prisma scripts` | — | Không hardcode key |
| R11 | `\$\{[^}]*(question\|userQuestion\|content)[^}]*\}` | `modules/ai/prompts/system*.ts` | — | Câu hỏi không vào system prompt |
| R11 | `dangerouslySetInnerHTML` | `app components` | — | AI output render dạng text |
| Layer | `from ['"]next/` | `modules` | — | Domain độc lập framework (NFR-MAINT-001) |
| R5 | `NEXT_PUBLIC_SUPABASE\|supabase-js\|@supabase/` | `app components lib modules` | — | Không đi qua Supabase Data API |

Ghi chú vận hành: `/verify` chạy `grep -rnE` với phạm vi trên, rồi `grep -vE` theo cột loại trừ; trong
cột Pattern, `\|` là ký tự `|` đã escape cho bảng Markdown.

## 2. Ngoài phạm vi sản phẩm

- Đăng nhập, đồng bộ lịch sử giữa thiết bị (Phase 2 theo PLAN).
- Thanh toán, credit, gói premium (định hướng `free`).
- Reader thật, booking.
- Spread 5 lá; tiếng Anh; chia sẻ reading công khai; blog; voice; theme sáng.
- Hiển thị công khai nghĩa core và ý nghĩa theo chủ đề trên trang `/cards` (A2, A6).

## 3. Ngoài phạm vi kỹ thuật

- Không đảm bảo nhận diện lại người dùng khi họ xoá cookie, đổi trình duyệt hay dùng ẩn danh (PLAN §6.1).
- Rate limit dựa trên PostgreSQL, chính xác trong cửa sổ cố định, không chống được tấn công phân tán
  quy mô lớn — đó là việc của Vercel Firewall.
- Bộ phân loại khủng hoảng dựa trên từ khoá: không hiểu ngữ cảnh mỉa mai/ẩn dụ; ưu tiên chặn nhầm.
- Không streaming luận giải ở MVP (structured JSON trả một lần).
- Không mã hoá cột ở tầng ứng dụng; dựa vào mã hoá at-rest của Supabase + TLS.

## 4. Ngoại lệ đã duyệt

| # | Rule | Ngoại lệ | Lý do | Người duyệt | Ngày |
|---|---|---|---|---|---|
| — | — | (chưa có) | — | — | — |
