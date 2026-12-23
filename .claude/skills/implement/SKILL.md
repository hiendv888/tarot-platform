---
name: implement
description: "Phase 4 — implement một task Tarot Platform theo TDD: đọc T-NNN, viết test trước và chạy đỏ, viết code, chạy test xanh, /verify, cập nhật BACKLOG + task file, commit mang T-NNN. Task chạm diễn giải dùng golden fixture + fake LLM, không gọi LLM thật. Dùng khi user nói 'implement T-NNN', 'làm task tiếp theo', hoặc chỉ định một task file."
user-invocable: true
disable-model-invocation: false
argument-hint: "T-NNN | path/to/task.md | next"
allowed-tools: Read, Grep, Glob, Bash, Edit, Write
---

# Phase 4: IMPLEMENT

<HARD-GATE>
1. Test phải được viết và **chạy fail** trước khi viết code sản xuất. Không có red thì green vô nghĩa.
2. Không sửa test để test pass. Test sai thì sửa test kèm lý do ghi vào task Notes; test đúng mà fail
   thì sửa code.
3. Task chỉ chuyển `DONE` khi: test pass + `/verify` pass + BACKLOG cập nhật + có commit mang `T-NNN`.
4. Không kết thúc lượt khi BACKLOG còn `IN_PROGRESS` (hook `gate-stop` chặn).
</HARD-GATE>

Lệnh trong skill này là **tên** trong bảng `specs/TECHNICAL.md §Lệnh chuẩn` (`test-one`, `test`,
`build`…). Đọc bảng đó trước; ô còn `TBD` ⇒ STOP, quay lại `/plan`.

## Quy trình

`next` ⇒ chọn task `PENDING` đầu tiên theo thứ tự dependency epic trong `tasks/BACKLOG.md` mà mọi
`Depends` đã `DONE`.

1. **Đọc task.** `tasks/T-NNN.*.md` toàn bộ + các FR-ID nó `Implements:` trong `specs/FUNCTIONAL.md`
   + section liên quan trong `specs/DESIGN.md`. Dependency chưa `DONE` → STOP, báo user.
2. **Đánh dấu `IN_PROGRESS`** trong `tasks/BACKLOG.md`, đúng ô Status.
3. **Viết test trước.**
   - Pipeline diễn giải → golden fixture (đường dẫn ở `TECHNICAL.md §Golden test`) + fake LLM client.
     Không gọi LLM thật trong test. Chưa có fixture cho case cần thiết → tạo fixture với
     `expected.json` viết từ FR, không từ output của code vừa viết.
   - Draw engine → inject nguồn ngẫu nhiên qua interface để test xác định; thêm test thống kê nhẹ
     (phân phối không lệch rõ rệt) nếu FR yêu cầu.
   - Dữ liệu của user → test hai-user: A không đọc/sửa/xoá được tài nguyên của B (R9).
   - Thanh toán → webhook trùng, sai chữ ký, đến sai thứ tự; assert ledger chỉ có một entry (R6).
   - Chạy test, xác nhận **fail đúng lý do mong đợi** — không phải fail vì compile/import error.
4. **Viết code.** Đúng module theo DESIGN. File mới mở đầu bằng comment `Implements: FR-...`.
5. **Chạy test** của task (`test-one`) → xanh, rồi `test` toàn bộ → không làm đỏ test cũ.
6. **Chạy `/verify`** cho scope của task.
7. **Cập nhật** BACKLOG (`DONE`) và task file (mục Resolution ngắn: đã làm gì, lệch gì so với plan,
   vì sao). Commit một dòng: `T-NNN <mô tả> — Implements: FR-...`.

## Ràng buộc code

Hook `guard-secrets-pii` chặn write cho hai dòng đầu; các dòng còn lại do `/verify` boundary scan và
`/review` bắt — không có nghĩa là được phép.

| Thay vì | Dùng |
|---|---|
| `console.log(req.body)`, log `question`/`email`/`birthDate` | log `readingId`, `userId`, `status`, độ dài |
| `const apiKey = "sk-..."` | đọc từ env/secret manager qua module config |
| `Math.random()` / `random.random()` để rút bài | CSPRNG (`crypto.randomInt`, `secrets.randbelow`, `SecureRandom`) chỉ trong module `DRAW` |
| đọc `cards` từ request body | server rút, bỏ qua mọi input lá bài từ client |
| nối câu hỏi vào system prompt | câu hỏi trong khối data có delimiter, prompt template có version |
| gọi LLM SDK trực tiếp trong handler | qua LLM gateway của module `READ` (timeout, retry, cost guard) |
| `user.credits -= 1` | ghi entry ledger trong transaction, có `idempotency_key` |
| `findReading(id)` | `findReading(id, sessionUserId)` qua policy chung |
| chuỗi prompt inline trong code | file prompt có version, đường dẫn theo DESIGN §5 |

## Ba thứ luôn phải nghĩ tới

1. **Nhánh thất bại trước nhánh thành công.** LLM timeout, hết credit, webhook trùng, câu hỏi khủng
   hoảng, deck content thiếu — mỗi cái có hành vi tường minh. Không `catch {}` rỗng, không trả nội
   dung cắt cụt như hoàn chỉnh (R7).
2. **Ai sở hữu sự thật.** Lá bài: server (`DRAW`). Số dư: ledger (`PAY`). Ý nghĩa lá: deck content có
   version. LLM và client không sở hữu thứ nào trong ba thứ đó.
3. **Điều gì persist trước.** Reading `DRAWN` nằm trong DB trước khi gọi LLM; entry ledger được ghi
   trước khi cấp nội dung trả phí. Không có đường nào bỏ qua bước persist.

## Anti-Patterns

- **Viết code trước, test sau "cho nhanh".** Với diễn giải, test-after nghĩa là `expected.json` được
  chép từ output của prompt vừa viết — fixture đó chứng minh code bằng chính nó.
- **Gọi LLM thật trong test "cho chắc".** Test chậm, tốn tiền, không xác định, và sẽ bị skip trên CI
  sau vài lần đỏ ngẫu nhiên — đúng lúc cần nó nhất.
- **Mock tầng truy cập dữ liệu khi test owner check.** Test hai-user phải chạy trên DB thật
  (`test-integration`); mock thì chỉ chứng minh mock trả đúng.
- **Gom nhiều task vào một lượt** vì "chúng liên quan". Một task, một trạng thái BACKLOG, một verify,
  một commit.
- **Đánh `DONE` khi test xanh nhưng chưa `/verify`.** Test xanh không nói gì về boundary scan, golden
  coverage hay traceability.
- **Sửa non-negotiable trong `CLAUDE.md` hoặc nới hook để thôi bị chặn.** Cần ngoại lệ thật: dừng,
  trình bày với user, ghi `specs/BOUNDARIES.md §Ngoại lệ đã duyệt`, rồi mới làm.
