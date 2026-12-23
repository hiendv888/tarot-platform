# SRS — OVERVIEW

> Nguồn: `docs/Lên kế hoạch website tarot.pdf` (gọi tắt `PLAN`, 81 trang, 2026-12-23) · INPUT 2026-12-23 ·
> Cập nhật: 2026-12-23 · Chế độ: `/autopilot --autonomous` — mọi điểm tự quyết ghi `[ASSUMED]` ở §9.

`PLAN` gồm hai phần: phần 1 (tr. 1–32) là đề xuất giải pháp; phần 2 (tr. 33–81) là Solution Design
v1.0 lập sau khi chủ dự án chốt 4 quyết định (tr. 32: ngôn ngữ `vi`, spread `both`, follow-up `yes`,
định hướng `free`). Hai phần mâu thuẫn thì phần 2 thắng (mới hơn) — chi tiết ở `FUNCTIONAL.md §Mâu
thuẫn nguồn đã gỡ`.

## 1. Vấn đề

Người dùng Việt muốn xem tarot online nhanh, không phải đăng ký, nhưng các trang hiện có thường hoặc
chỉ hiển thị ý nghĩa lá rời rạc (không liên kết với câu hỏi), hoặc dùng AI tự "rút bài" và bịa ý
nghĩa — không kiểm chứng được. Chủ dự án cần một website có trải nghiệm bốc bài trực quan, dữ liệu 78
lá nằm sẵn trên hệ thống, và AI chỉ làm lớp luận giải dựa trên dữ liệu đó, với chi phí token đo và
kiểm soát được ngay từ MVP (PLAN §1, §5.1, §11.4).

## 2. Sản phẩm

Website tarot tiếng Việt, miễn phí, không cần đăng nhập. Mỗi trình duyệt là một người dùng ẩn danh.
Luồng chính: **chuẩn bị năng lượng (thạch anh) → đặt câu hỏi + chủ đề → chọn spread 1 lá / 3 lá →
server rút bài → lật bài → AI (OpenAI) luận giải có cấu trúc → hỏi tiếp (follow-up) → lưu lịch sử
theo trình duyệt**. Kèm tra cứu 78 lá và dashboard chi phí AI tối giản cho quản trị.

## 3. Scope

| IN (MVP) | OUT (kèm lý do) |
|---|---|
| Trang chủ, giới thiệu, chính sách dữ liệu (PLAN F01, §10.2) | Đăng nhập Google/email — PLAN F14 "Không", §10.1 P2 |
| Định danh ẩn danh theo trình duyệt, cookie HttpOnly, session token hash (F02, §5) | Thanh toán, credit, premium — PLAN F15 "Không", định hướng `free` |
| Chuẩn bị năng lượng: thạch anh, hướng dẫn thở (F03, §10.3) | Voice AI, audio meditation — PLAN F16 "Không" |
| Câu hỏi + chủ đề (tình yêu, công việc, tài chính, gia đình, tổng quan) (F04) | Spread tuỳ chọn số lá không luận giải (tham khảo có, không hợp sản phẩm luận giải) |
| Spread One Card và Three Cards (F05, quyết định `both`); trải bài chuyên sâu (INPUT 2026-12-23): Nhịp tuần 4, Năm lá 5 (PLAN-1 §3.3), Ngã rẽ 5, Gỡ rối 4, Hai người 6, Thập tự Celtic 10; rút ngẫu nhiên tất cả; nghe luận giải | Tiếng Anh / song ngữ — quyết định `vi` |
| Rút bài ở server bằng CSPRNG, persist trước diễn giải (F06, §7) | Reader thật / marketplace — PLAN chỉ có AI |
| Animation lật bài, reduced-motion (F07, §3.2) | Chia sẻ reading bằng link — PLAN §11.3 là gợi ý, không thuộc F01–F16 |
| AI luận giải có cấu trúc qua OpenAI Responses API (F08, §8) | Dark/Light theme, favorite cards, blog, CMS — PLAN §11.5 "cân nhắc" |
| AI follow-up giới hạn theo reading (F09, quyết định `yes`) | `user_summary` — PLAN §5.4 "giai đoạn 2" |
| Lưu và xem lại lịch sử, lọc theo chủ đề, xoá (F10, F11, §HIST) | Đồng bộ lịch sử giữa thiết bị — hệ quả của định danh ẩn danh (§6.1) |
| Tra cứu 78 lá (F12 "bản cơ bản") | Hiển thị công khai nghĩa core và ý nghĩa theo chủ đề trên trang `/cards` — MVP dùng làm grounding và trang kết quả (A2, A6) |
| Lá bài mỗi ngày (PLAN §10.2 mục 6, §11.2) | |
| Nghĩa chung hiện đại + mô tả hình (core) và ý nghĩa theo chủ đề (tình yêu, công việc, tài chính, gia đình) làm grounding (PLAN §6.1, INPUT 2026-12-23) | |
| Admin dashboard chi phí AI tối giản (F13, §11.4) | |
| Crawler dữ liệu 78 lá + ảnh về local (yêu cầu gốc tr. 1, §4, §6) | |
| CI/CD GitHub → Vercel, Preview + Production (§8, §11) | |

## 4. Actor

| Actor | Mô tả | Quyền chính |
|---|---|---|
| Người dùng ẩn danh | Một trình duyệt có cookie session hợp lệ; tự tạo ở lần tương tác đầu | Tạo reading, xem/xoá reading của chính mình, hỏi tiếp, xoá toàn bộ dữ liệu của mình |
| Khách chưa có session | Trình duyệt chưa có cookie hoặc cookie hết hạn/bị thu hồi | Xem trang public, tra cứu lá bài |
| Admin | Người vận hành, xác thực bằng credential cấu hình qua env (A5) | Xem dashboard số liệu tổng hợp; không xem nội dung câu hỏi |
| Hệ thống bên ngoài | OpenAI API (luận giải), Supabase PostgreSQL (dữ liệu), Vercel (hosting), GitHub (CI) | — |
| Nguồn dữ liệu tarot | Project Gutenberg #43548 (văn bản Waite, bản in lại 1918), Wikimedia Commons (ảnh Rider–Waite–Smith 1909) | Chỉ được crawler đọc, ngoài request của người dùng |

## 5. Module

| Code | Tên | Trong scope | Ghi chú |
|---|---|---|---|
| USER | Định danh ẩn danh, session, preferences | Có | Thay cho `AUTH` ở MVP |
| DECK | Dataset 78 lá, crawler, content version, thư viện lá | Có | |
| DRAW | Spread config, rút bài, tạo reading, lá bài mỗi ngày | Có | Module duy nhất sinh lá bài (R1) |
| READ | Luận giải AI, follow-up, safety, prompt, LLM gateway | Có | Module duy nhất gọi LLM (R2) |
| HIST | Lịch sử reading, hội thoại, xoá | Có | |
| CONT | Trang public, SEO (metadata, sitemap, robots) | Có | Không có blog ở MVP |
| ADM | Dashboard quản trị tối giản | Có | |
| ANA | Theo dõi AI request: token, latency, lỗi, chi phí ước tính | Có | |
| SEC | Bảo mật xuyên suốt: rate limit, CSRF, header, xoá dữ liệu | Có | |
| OPS | CI/CD, môi trường, migration, seed, vận hành | Có | |
| UI | Design system, a11y, reduced motion, trạng thái loading/lỗi | Có | Chỉ tiếng Việt |
| AUTH | Đăng nhập | Không | PLAN F14 |
| PAY | Thanh toán, credit | Không | PLAN F15, định hướng `free` |
| RDR | Reader thật | Không | Chỉ AI |
| NOTI | Email/push | Không | Không có tài khoản liên lạc được |

Chỉ dùng code trong bảng này (dòng "Có") cho `FR-{MODULE}-{NNN}`.

## 6. Glossary

| Thuật ngữ | Định nghĩa trong hệ thống |
|---|---|
| Deck | Bộ 78 lá Rider–Waite–Smith: 22 Major Arcana + 4 bộ Minor Arcana × 14 lá |
| Deck content | Dataset lá bài có `content_version`: tên EN/VI, keywords, ý nghĩa xuôi/ngược, mô tả, nguồn, license, ảnh. Là grounding duy nhất cho diễn giải |
| Spread | Cấu hình trải bài có version: `one_card` (vị trí `message`) và `three_cards` (`past`, `present`, `future`) |
| Reading | Một lần trải bài của một user: câu hỏi, chủ đề, spread, các lá đã rút (immutable), trạng thái, kết quả luận giải |
| Orientation | Chiều lá: `upright` (xuôi) hoặc `reversed` (ngược) |
| Snapshot | Bản sao ý nghĩa lá tại thời điểm rút, lưu cùng reading để lịch sử không đổi khi deck content cập nhật |
| Interpretation | Kết quả luận giải có cấu trúc (summary, cards_analysis, …, disclaimer) do AI sinh, lưu kèm `prompt_version` + `model` |
| Follow-up | Câu hỏi tiếp theo trong phạm vi một reading đã luận giải; không đổi lá, không tạo reading mới |
| Conversation message | Một tin `user` hoặc `assistant` gắn với user và reading; nguồn của "5 tin gần nhất" |
| AI request | Một lần gọi LLM (initial_interpretation hoặc follow_up) với token, latency, trạng thái, idempotency key |
| Session token | Chuỗi ngẫu nhiên ≥ 256 bit trong cookie HttpOnly — credential của trình duyệt; DB chỉ lưu HMAC-SHA256 |
| Crisis topic | Câu hỏi liên quan tự hại, tự sát, bạo lực, xâm hại — dừng reading, không gọi LLM (R4) |
| Daily card | Reading `one_card` đặc biệt, tối đa 1 lần/ngày/user theo giờ Việt Nam |
| Credit | Không áp dụng ở MVP (sản phẩm miễn phí). Tương đương kiểm soát: quota AI theo user/ngày |

## 7. Context diagram

```mermaid
flowchart LR
  U[Người dùng - trình duyệt] -->|HTTPS, cookie HttpOnly| W[Next.js trên Vercel<br/>UI + Route Handlers]
  A[Admin] -->|Basic auth| W
  W --> DB[(Supabase PostgreSQL)]
  W -->|chỉ khi luận giải / follow-up| LLM[(OpenAI Responses API)]
  C[Crawler Python - chạy local] -->|fetch 1 lần| SRC[(Gutenberg + Wikimedia Commons)]
  C -->|JSON + WebP| REPO[(Repo: data/tarot, public/tarot)]
  REPO -->|seed khi deploy| DB
  GH[GitHub] -->|push/PR| CI[GitHub Actions + Vercel build]
  CI --> W
```

## 8. Ràng buộc

- Pháp lý: Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân — câu hỏi tarot có thể chứa thông tin
  nhạy cảm (tình cảm, sức khoẻ, gia đình). Cần thông báo rõ dữ liệu được lưu và gửi tới OpenAI, và
  chức năng xoá (PLAN §12).
- Bản quyền: chỉ dùng nội dung có nguồn và license rõ (PLAN §4.3). Văn bản Waite (bản 1910/1911, dùng
  qua bản in lại *The Illustrated Key to the Tarot*, de Laurence 1918 — Gutenberg #43548, phần
  Divinatory Meanings trùng nguyên văn) và tranh Pamela Colman Smith (1909) là public domain tại Việt Nam và Hoa Kỳ
  (tác giả mất 1942 và 1951, quá 50 năm theo Luật SHTT VN Điều 27; xuất bản trước 1930 theo luật Mỹ).
- Chi phí: Vercel, Supabase free tier ở giai đoạn đầu; OpenAI pay-as-you-go (PLAN §13). Model đọc từ
  `OPENAI_MODEL`, không hardcode.
- Hạ tầng có sẵn (2026-12-23): repo `hiendv888/tarot-platform`, Vercel project `tarot-platform`
  (region `sin1`, nối GitHub — push `main` = production), skeleton Next.js 16.5.3 + Tailwind 4 +
  Node 22. Supabase đang được cấp phát; `OPENAI_API_KEY` chủ dự án nhập.
- Một developer + coding agent; MVP chia milestone M1–M5 (PLAN §15).

## 9. Giả định chờ xác nhận

Chạy `--autonomous` theo yêu cầu "hỏi confirm ít nhất có thể" (INPUT 2026-12-23). Mọi điểm dưới đây
đã được tự quyết; chủ dự án sửa ở đây rồi chạy `/specify --revise`.

| # | Giả định `[ASSUMED]` | Lý do | FR/NFR bị ảnh hưởng |
|---|---|---|---|
| A1 | Non-negotiable R1–R12 chốt theo bản đề xuất trong `CLAUDE.md`, với R6 đổi từ "ledger tiền" sang "chi phí AI do server kiểm soát" và R12 bỏ phần tiền | Sản phẩm miễn phí (PLAN tr. 32), không có ledger; rủi ro tương đương là chi phí OpenAI (PLAN §11.4, §8.6) | FR-READ-*, FR-ANA-*, NFR-COST-* |
| A2 | **Đã chốt INPUT 2026-12-23 (thay giả định cũ "grounding = nguyên văn Waite"):** grounding chính là lớp core `data/tarot/interpretations/core.json` — keywords + nghĩa theo chiều theo cách đọc Rider–Waite–Smith hiện đại và `imagery` (mô tả hình, đã đối chiếu ảnh thật), LLM soạn offline, LLM khác duyệt, `review_status=llm-reviewed`; field `null` → nguyên văn Waite (crawler, public domain). Bản tiếng Việt `vi.json` là bản dịch Waite, chủ dự án đã duyệt (`approved`), hiển thị ở `/cards`. Chủ dự án duyệt lại lớp core sau | Waite 1910 quá cổ (The Fool xuôi "folly, mania") làm luận giải lệch cách đọc hiện nay; không có nguồn có license cho nghĩa hiện đại; gửi mô tả hình thay ảnh để tiết kiệm token | FR-DECK-001..008, FR-DECK-014, FR-READ-005 |
| A3 | Ảnh 78 lá lấy từ Wikimedia Commons, bộ quét Rider–Waite–Smith public domain, lưu WebP + thumbnail trong `public/tarot/cards/` | PLAN §4.3 ưu tiên RWS public domain, §4.4 ảnh local WebP | FR-DECK-003 |
| A4 | Ngưỡng mặc định (đổi qua env): câu hỏi ≤ 500 ký tự; follow-up ≤ 500 ký tự, tối đa 5 follow-up/reading; tạo reading 20 lần/giờ/user và 60 lần/giờ/IP; gọi AI 30 lần/ngày/user (`AI_MAX_REQUESTS_PER_USER`) và 2000 lần/ngày toàn hệ thống (`AI_MAX_REQUESTS_PER_DAY`, bổ sung sau security review 2026-12-23); retry luận giải tối đa 3 lần/reading; input ≤ 4500 token ước tính (`AI_MAX_INPUT_TOKENS`; 3000 → 4500 theo INPUT 2026-12-23; với interpretation-v3 + bối cảnh 500 ký tự, worst case giữ được 3/5 tin history, context-builder cắt tin cũ nhất trước), output ≤ 1200 (`OPENAI_MAX_OUTPUT_TOKENS`, follow-up) và ≤ 2500 cho luận giải lần đầu (`OPENAI_MAX_OUTPUT_TOKENS_READING`, INPUT 2026-12-23 phương án B); bối cảnh ≤ 500 ký tự (FR-READ-020) | PLAN yêu cầu giới hạn (§8.5, §12, "follow-up có giới hạn" tr. 32) nhưng không cho con số | FR-DRAW-006, FR-READ-009, FR-READ-016, FR-SEC-001, NFR-COST-* |
| A5 | Admin xác thực bằng HTTP Basic auth với `ADMIN_USERNAME` / `ADMIN_PASSWORD` trong env; thiếu env thì `/admin` trả 404 | PLAN F13 "tối giản", không có hệ thống tài khoản | FR-ADM-001 |
| A6 | **Đã chốt INPUT 2026-12-23 (thay giả định cũ "không tự sinh"):** ý nghĩa theo chủ đề cho 4 chủ đề `love`, `career`, `finance`, `family` × 2 chiều do LLM soạn offline từ lớp core, một LLM khác duyệt (verdict `pass` kèm `evidence` trích nguyên văn nguồn), qua cổng tất định, ghi provenance (`review_status=llm-reviewed`). Dùng cho MVP và các bản sau; chủ dự án duyệt lại sau (`approved`). Chủ đề `general` dùng nghĩa chung. Đoạn trượt duyệt để trống → quay về nghĩa chung | PLAN §6.1 yêu cầu; không có nguồn có license cho nội dung theo chủ đề; chủ dự án chấp nhận nội dung LLM soạn có kiểm soát | FR-DECK-009, FR-DECK-013 |
| A7 | Bộ phân loại khủng hoảng (R4) dùng bộ từ khoá tiếng Việt (có dấu, không dấu, viết tắt) + tiếng Anh, thiên về chặn nhầm hơn bỏ sót; kênh hỗ trợ hiển thị: 115 (cấp cứu), 113 (công an), 111 (tổng đài bảo vệ trẻ em). Bộ từ khoá và kênh hỗ trợ chờ chủ dự án duyệt | PLAN §8.3 cấm kết luận y tế/sợ hãi nhưng không nêu chủ đề khủng hoảng; R4 là non-negotiable đề xuất | FR-READ-002, FR-READ-003, NFR-SAFE-001 |
| A8 | "5 tin gần nhất" cho luận giải lần đầu lấy từ lịch sử toàn user (đúng yêu cầu gốc tr. 1), đặt trong khối "bối cảnh trước đây" có nhãn rõ; follow-up chỉ dùng 5 tin thuộc reading hiện tại | Yêu cầu gốc tr. 1 và §8.4 vs. §18.2 — xem §Mâu thuẫn nguồn đã gỡ #2 | FR-READ-006, FR-READ-014 |
| A9 | Tin `assistant` lưu cho luận giải lần đầu là bản rút gọn (`summary` + `advice`), không phải toàn bộ JSON | Tối ưu token khi tin này quay lại làm context (PLAN §5.7, §8.5) | FR-HIST-004 |
| A10 | Không dùng CLI shadcn/ui; tự viết vài primitive (Button, Card, Dialog) theo cùng phong cách, dùng Tailwind 4 | Giảm dependency (PLAN §16 "Do not install unnecessary dependencies"); design tự thiết kế | FR-UI-001 |
| A11 | Lá bài mỗi ngày (Daily Tarot) thuộc MVP mức Should | PLAN §10.2 liệt kê section Daily Tarot trên trang chủ của Solution Design | FR-DRAW-008 |
| A12 | Giới hạn session mỗi user = 5 session còn hiệu lực; vượt thì thu hồi session cũ nhất | PLAN §5.3 "giới hạn số session trên user", không cho con số | FR-USER-006 |
| A13 | Chi phí ước tính tính theo bảng giá từng model trong env `AI_PRICING_JSON` (USD / 1M token: input, output, cached), không hardcode | Hai model giá khác nhau (A14); giá thay đổi theo thời gian (PLAN §13) | FR-ANA-002 |
| A14 | Model theo bước: `gpt-6.2-sol` cho luận giải đầu, `gpt-6-luna` cho follow-up (env `OPENAI_MODEL_READING` / `OPENAI_MODEL_FOLLOWUP`, fallback `OPENAI_MODEL`) | Quyết định chủ dự án INPUT 2026-12-23 dựa trên benchmark n=1/tình huống — đánh giá lại bằng số liệu `ai_requests` (latency, lỗi) sau go-live | FR-READ-018, NFR-PERF-005, NFR-COST-004 |
| A15 | Danh sách spread chuyên sâu và tên/ý nghĩa vị trí do hệ thống tự thiết kế (trang tham khảo chỉ nêu tên spread + mục đích); Thập tự Celtic dùng 10 vị trí theo "The Ancient Celtic Method" trong sách Waite (public domain); Năm lá theo PLAN-1 §3.3 | Trang tham khảo không công bố vị trí; tránh sao chép nội dung của họ | FR-DRAW-010 |
| A16 | Quota AI có trọng số (review fix T-046, 2026-12-23): spread 7–10 lá tính 2 lượt quota mỗi attempt; 1–6 lá và follow-up 1 lượt — trần `AI_MAX_REQUESTS_PER_USER` / `AI_MAX_REQUESTS_PER_DAY` (30 / 2000) tính theo lượt, không theo số lời gọi. Ngân sách token vào/ra và timeout tăng theo số lá, độ dài mỗi lá giảm khi ≥ 5 lá. Chờ chủ dự án duyệt trọng số | Trần 2000 lời gọi/ngày được duyệt theo chi phí trần của spread nhanh; attempt 7–10 lá có trần token khoảng gấp đôi (đo thật Thập tự Celtic 6155/2017 token so với ~3500/1300 của 3 lá) — tính 2 lượt giữ nguyên phong bì chi phí ngày đã duyệt; 4–6 lá đo thật gần spread nhanh nên giữ 1 lượt. Tránh AI_INCOMPLETE / TokenBudgetError với 10 lá | FR-READ-016, FR-READ-022 |
| A17 | Nghe luận giải dùng Web Speech API của trình duyệt, chỉ giọng vi-VN cài sẵn trên máy (`localService`), không gọi dịch vụ TTS trả phí; ẩn nút khi trình duyệt không hỗ trợ; máy chỉ có giọng online thì vô hiệu nút kèm lý do | Không thêm chi phí và dữ liệu ra ngoài (giọng online gửi văn bản lên máy chủ của hãng — R5) | FR-UI-016 |
