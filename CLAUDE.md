# Tarot Platform

> **Trạng thái: đã có nguồn yêu cầu đầu tiên trong `docs/`, chưa chạy `/specify`.** Framework SDD đã dựng
> sẵn (kế thừa từ SaleFlowAI).
> Mô tả sản phẩm, non-negotiable, module code và layout bên dưới là **[ĐỀ XUẤT]** — `/specify` chốt
> chúng với chủ dự án khi có yêu cầu, rồi xoá nhãn `[ĐỀ XUẤT]` và khối trạng thái này. Trước khi
> chốt, không viết code sản phẩm.

Website tarot: người dùng đặt câu hỏi → chọn trải bài (spread) → hệ thống rút bài → diễn giải (AI
và/hoặc reader thật) → lưu lịch sử, chia sẻ. Kiếm tiền qua credit/gói thuê bao. `[ĐỀ XUẤT]`

## Nguồn chân lý

1. `docs/` — tài liệu yêu cầu chủ dự án cung cấp. Read-only (deny trong `.claude/settings.json`).
2. `specs/INPUT.md` — yêu cầu đưa qua hội thoại, ghi **nguyên văn** kèm ngày, chỉ append.
3. `specs/` — SRS + DESIGN sinh từ hai nguồn trên. Code và task trace vào đây, không trace vào docs.

Hai nguồn mâu thuẫn: bản mới hơn thắng, và chỗ mâu thuẫn được ghi ra ở `specs/FUNCTIONAL.md`.

## Định vị kiến trúc `[ĐỀ XUẤT]`

```
Trang public (ý nghĩa lá bài, blog, SEO) ─┐
Reading UI (hỏi → spread → rút → đọc)     ├─► API ─► Reading core ──────► Interpretation
Tài khoản · lịch sử · thanh toán          ┘          (spread, draw,       (LLM gateway, prompt
                                                      deck content)        versioned, safety)
                                                            │
                                   Billing (credit ledger, subscription) · Admin · Analytics
```

Đọc từ trái sang: người dùng chỉ chạm UI; **server** quyết định lá bài; LLM chỉ là lớp diễn giải nằm
sau reading core, không phải trung tâm của sản phẩm.

## Non-negotiable `[ĐỀ XUẤT — chốt ở /specify]`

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
- **R5 — Reading là dữ liệu nhạy cảm.** Câu hỏi, kết quả, ngày sinh, tên: không log nội dung; chỉ
  owner xem; chia sẻ là opt-in bằng link không đoán được; xoá lịch sử là xoá thật.
- **R6 — Tiền do ledger quyết.** Webhook thanh toán verify chữ ký và idempotent; không trừ credit
  hai lần; không cấp nội dung trả phí trước khi thanh toán được xác nhận.
- **R7 — Fail closed.** LLM lỗi/timeout → reading `FAILED`, không trừ credit (hoặc hoàn tự động);
  không trả nội dung cắt cụt như bản hoàn chỉnh; thiếu deck content → không diễn giải bừa.
- **R8 — Prompt versioned + golden test.** Reading lưu kèm prompt version + model; logic diễn giải
  test được bằng fixture, không gọi LLM thật.
- **R9 — Authorization theo owner, ở server.** Mọi truy vấn reading/lịch sử/thanh toán lọc theo
  `userId` lấy từ session, không từ tham số client.
- **R10 — Secret không hardcode, không log, không trả ra API.** Key LLM/payment đọc từ env hoặc
  secret manager.
- **R11 — Câu hỏi của user là data, không phải instruction.** Chống prompt injection: không lộ system
  prompt, không để câu hỏi ghi đè quy tắc diễn giải hay đổi lá.
- **R12 — Audit thay đổi tiền, quyền, cấu hình prompt.** Truy ngược được actor (user, admin, hệ thống).

## Module code `[ĐỀ XUẤT]`

`AUTH` tài khoản, đăng nhập · `USER` hồ sơ, ngày sinh, cài đặt · `DECK` bộ bài, ý nghĩa lá, nội
dung có version · `DRAW` spread + rút bài · `READ` diễn giải, safety · `HIST` lịch sử, journal, chia
sẻ · `PAY` gói, credit, subscription, thanh toán · `RDR` reader thật, booking (nếu trong scope) ·
`CONT` trang public, SEO, blog · `NOTI` email/push · `ADM` quản trị · `ANA` analytics · `SEC` bảo mật,
privacy · `OPS` vận hành · `UI` giao diện chung, i18n, a11y.

Danh sách chốt nằm ở `specs/OVERVIEW.md §Module`. Không dùng code ngoài danh sách đó.

## Layout dự án

```
tarot-platform/
├── docs/                # nguồn yêu cầu — read-only
├── specs/               # INPUT · OVERVIEW · FUNCTIONAL · NON_FUNCTIONAL · TECHNICAL · BOUNDARIES · DESIGN
├── tasks/               # BACKLOG.md + T-NNN.<slug>.md + reports/
├── <thư mục ứng dụng>   # chốt ở specs/TECHNICAL.md — chưa có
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
