# Tarot Platform

> **Trạng thái: spec đã chốt ở `/specify` 2026-12-23 (chế độ `--autonomous`).** Các điểm tự quyết
> nằm ở `specs/OVERVIEW.md §9 Giả định chờ xác nhận` — chủ dự án sửa ở đó rồi chạy `/specify --revise`.

Website tarot tiếng Việt, miễn phí, không đăng nhập: người dùng chuẩn bị năng lượng (thạch anh) → đặt
câu hỏi + chủ đề → chọn spread 1 lá / 3 lá → **server** rút bài → AI (OpenAI) luận giải có cấu trúc →
hỏi tiếp → lưu lịch sử theo trình duyệt (mỗi trình duyệt là một user ẩn danh). Kèm tra cứu 78 lá và
dashboard chi phí AI. Nguồn: `docs/Lên kế hoạch website tarot.pdf`.

## Nguồn chân lý

1. `docs/` — tài liệu yêu cầu chủ dự án cung cấp. Read-only (deny trong `.claude/settings.json`).
2. `specs/INPUT.md` — yêu cầu đưa qua hội thoại, ghi **nguyên văn** kèm ngày, chỉ append.
3. `specs/` — SRS + DESIGN sinh từ hai nguồn trên. Code và task trace vào đây, không trace vào docs.

Hai nguồn mâu thuẫn: bản mới hơn thắng, và chỗ mâu thuẫn được ghi ra ở `specs/FUNCTIONAL.md`.

## Định vị kiến trúc

```
Trang public (lá bài, about, SEO)    ─┐
Reading UI (thạch anh → hỏi → rút)   ├─► /api/v1 ─► Reading core ──────► Interpretation
Lịch sử theo trình duyệt (cookie)    ┘             (spread, draw,       (safety → prompt versioned
                                                     deck content)        → OpenAI adapter)
                                                           │
                                  AI quota + ai_requests (chi phí) · Admin dashboard
```

Đọc từ trái sang: người dùng chỉ chạm UI; **server** quyết định lá bài; LLM chỉ là lớp diễn giải nằm
sau reading core, không phải trung tâm của sản phẩm.

## Non-negotiable

Sau khi chốt, đây là contract của sản phẩm: vi phạm là defect, không phải style issue.
`specs/BOUNDARIES.md` ánh xạ từng rule thành NEVER/ALWAYS/ASK và pattern boundary scan.

- **R1 — Server rút bài.** Lá bài, thứ tự, chiều xuôi/ngược do server rút bằng CSPRNG và persist
  trước mọi bước diễn giải. Client không gửi lá bài; reading đã rút là immutable.
- **R2 — LLM chỉ diễn giải.** Không chọn hay đổi lá, không bịa ý nghĩa ngoài deck content có
  version dùng làm grounding, không hứa giá/khuyến mại/quyền lợi.
- **R3 — Không khẳng định thay chuyên gia.** Không đưa kết luận y tế, pháp lý, tài chính như sự
  thật; không tiên đoán cái chết, bệnh tật. Có disclaimer "tham khảo".
- **R4 — Chủ đề khủng hoảng dừng reading.** Tự hại, bạo lực, xâm hại → không bói; hiển thị kênh hỗ
  trợ. Bộ phân loại chạy trước LLM, không phụ thuộc LLM tự giác.
- **R5 — Reading là dữ liệu nhạy cảm.** Câu hỏi, kết quả, hội thoại: không log nội dung; chỉ owner
  xem; không chia sẻ công khai ở MVP; xoá lịch sử là xoá thật.
- **R6 — Chi phí AI do server quyết.** Không gọi LLM lại cho reading đã `COMPLETED` hay cho
  idempotency key đã xử lý; không gọi LLM khi xem lịch sử; quota lời gọi AI theo user/ngày và trần
  token input/output áp ở server. (Sản phẩm miễn phí — không có ledger tiền.)
- **R7 — Fail closed.** LLM lỗi/timeout → reading `FAILED`, retry được trên cùng lá; không trả nội
  dung cắt cụt như bản hoàn chỉnh; thiếu deck content hoặc cấu hình → không diễn giải bừa.
- **R8 — Prompt versioned + golden test.** Reading lưu kèm prompt version + model; logic diễn giải
  test được bằng fixture, không gọi LLM thật.
- **R9 — Authorization theo owner, ở server.** Mọi truy vấn reading/lịch sử/hội thoại lọc theo
  `userId` lấy từ session cookie, không từ tham số client.
- **R10 — Secret không hardcode, không log, không trả ra API.** Key LLM, DB, session secret đọc từ
  env qua module config server-only.
- **R11 — Câu hỏi của user là data, không phải instruction.** Chống prompt injection: không lộ system
  prompt, không để câu hỏi ghi đè quy tắc diễn giải hay đổi lá.
- **R12 — Audit lời gọi AI, quyền admin, cấu hình prompt.** Mỗi lời gọi AI lưu prompt version, model,
  actor; truy cập admin, thu hồi session, xoá dữ liệu có log sự kiện (không PII).

## Module code

Trong scope: `USER` định danh ẩn danh, session, preferences · `DECK` dataset 78 lá, crawler, thư viện
lá · `DRAW` spread + rút bài · `READ` luận giải AI, follow-up, safety · `HIST` lịch sử, hội thoại, xoá ·
`CONT` trang public, SEO · `ADM` dashboard quản trị · `ANA` theo dõi AI request · `SEC` bảo mật,
privacy · `OPS` vận hành, CI/CD · `UI` giao diện chung, a11y.
Ngoài scope MVP: `AUTH`, `PAY`, `RDR`, `NOTI`.

Danh sách chốt nằm ở `specs/OVERVIEW.md §Module`. Không dùng code ngoài danh sách đó.

## Layout dự án

```
tarot-platform/
├── docs/                # nguồn yêu cầu — read-only
├── specs/               # INPUT · OVERVIEW · FUNCTIONAL · NON_FUNCTIONAL · TECHNICAL · BOUNDARIES · DESIGN
├── tasks/               # BACKLOG.md + T-NNN.<slug>.md + reports/
├── app/ components/     # Next.js 16 App Router: routes, route handler mỏng, UI
├── modules/             # domain: user · tarot · reading · history · ai · analytics · security
├── lib/ prisma/         # config, db, http, log · schema + migrations + seed
├── data/tarot/ public/tarot/ crawler/   # dataset 78 lá · ảnh WebP · crawler Python
├── tests/               # unit · integration · golden · e2e
└── .claude/             # skills · hooks · agents · workflows
```

## Convention

- Traceability ID: `FR-{MODULE}-{NNN}`, `NFR-{TYPE}-{NNN}`, `BR-{MODULE}-{NNN}`.
- Task file `tasks/T-NNN.<slug>.md` có dòng `Implements: FR-...`; file code/test mang comment
  `Implements: FR-...` ở đầu file hoặc trên class/hàm public.
- Lệnh build/test/lint **không hard-code trong skill**. Nguồn duy nhất: bảng `specs/TECHNICAL.md
  §Lệnh chuẩn`. Pattern boundary scan: bảng `specs/BOUNDARIES.md §Boundary scan`.
- Commit message một dòng, chứa `T-NNN` và `Implements: FR-...`.
- Voice tài liệu: senior solution architect Việt Nam — tiếng Việt có dấu, technical term giữ English.
  Không marketing adjective, bold tiết kiệm, không emoji decorator.

## Ràng buộc code do hook enforce

Hook `guard-secrets-pii` (PreToolUse) chặn write (exit 2) vào file nguồn ngoài thư mục test/fixture
khi phần text thêm vào:

- chứa secret dạng literal: key LLM/payment/cloud, private key, hoặc gán `apiKey|secret|password|token`
  bằng chuỗi dài không phải placeholder (R10);
- gọi log (`console.*`, `logger.*`, `logging.*`, `print`, `Log.*`…) với biến mang PII hoặc nội dung
  reading: `question`, `email`, `phone`, `birthDate`, `fullName`, `password`, `token`, `req.body`… (R5, R10).

Đây là quy tắc viết code, không phải gợi ý. Bị chặn thì file chưa hề thay đổi — sửa cách viết rồi ghi
lại. Các rule còn lại do `/verify` (boundary scan) và `/review` kiểm.

## Vòng đời làm việc

`/specify` → `/plan` → `/tasks` → `/implement` → `/verify` → `/review`. `/pipeline` chạy tự động Phase
4→7 trên backlog; `/autopilot` bọc toàn tuyến từ yêu cầu ra code; `/resume` dựng lại trạng thái khi
phiên đứt. Bug lọt ra ngoài vòng này sửa bằng `/bugfix` — regression test fail trước, sửa code chứ
không sửa test. Chi tiết bộ công cụ: `.claude/README.md`.

## Git, CI/CD, deploy

Repo: `git@github.com:hiendv888/tarot-platform.git`. Các skill dựa vào git (commit theo task,
`git log --grep=T-NNN`). Quy trình CI/CD và môi trường deploy bổ sung vào đây sau khi
`specs/TECHNICAL.md` chốt stack và hạ tầng.
