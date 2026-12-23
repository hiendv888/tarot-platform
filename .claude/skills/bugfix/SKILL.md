---
name: bugfix
description: "Sửa bug Tarot Platform theo TDD: nhận bug report T-NNN, test đang fail, hoặc mô tả của người dùng/vận hành; phân loại tầng, viết regression test fail trước (bug diễn giải tái hiện bằng golden fixture, bug thanh toán bằng webhook replay, bug quyền bằng test hai-user), chẩn nguyên nhân gốc, sửa code chứ không sửa test, chạy lại toàn bộ suite của tầng, ghi Resolution. Dùng khi user nói 'sửa bug', 'test đang fail', 'bị trừ tiền hai lần', 'reading bị lỗi', 'thấy reading của người khác'."
user-invocable: true
disable-model-invocation: false
argument-hint: "[T-NNN | test-failure | <mô tả triệu chứng>]"
allowed-tools: Read, Grep, Glob, Bash, Edit, Write
---

# BUGFIX

<HARD-GATE>
1. Regression test phải **chạy fail** trước khi chạm dòng code sản xuất nào. Test xanh ngay từ đầu
   nghĩa là chưa tái hiện được bug — không phải bug đã hết. Ngoại lệ duy nhất: bug hạ tầng theo mục
   "Khi KHÔNG viết được regression test", và khi đó phần tách được vẫn phải đỏ trước.
2. Không sửa test để test xanh. Test sai thì sửa kèm lý do + FR-ID viện dẫn, ghi vào bug report.
3. Bug diễn giải phải tái hiện bằng **golden fixture**, không bằng mô tả. `expected.json` viết từ FR,
   không chép output của code đang hỏng.
4. Sau khi sửa: **toàn bộ** suite của tầng bị chạm phải xanh, không chỉ test vừa thêm.
5. Không nới hook, không sửa non-negotiable trong `CLAUDE.md`, không thêm loại trừ vào boundary scan.
</HARD-GATE>

Lệnh lấy từ `specs/TECHNICAL.md §Lệnh chuẩn` theo tên (`test-one`, `test`, `golden`…).

## Đầu vào

| Đầu vào | Việc đầu tiên |
|---|---|
| `T-NNN` | đọc task/bug file toàn bộ + FR nó `Implements:` + file nguồn nó chỉ tới |
| `test-failure` | chạy `test`, đọc assertion lệch, xác định test nào và từ commit nào |
| Mô tả người dùng/vận hành | **chưa đủ để sửa.** Thu bằng chứng: readingId/paymentId, thời điểm, log (không PII), trạng thái DB |

"Tôi bị trừ tiền mà không có kết quả" là triệu chứng, ánh xạ tới ít nhất năm nguyên nhân: LLM timeout
mà hoàn credit không chạy, webhook đến hai lần, user bấm hai lần, reading `BLOCKED_SAFETY` vẫn trừ,
cổng thanh toán trừ nhưng webhook chưa tới. Sửa từ một câu kể là cách nhanh nhất để sửa nhầm tầng.

Chưa có bug report thì tạo `tasks/T-NNN.<slug>.md` (số = max hiện có + 1) theo schema của `/tasks`,
thêm dòng `Severity`, và thêm một dòng vào bảng `## Task` của `tasks/BACKLOG.md` đúng 7 cột. Bug
không có dòng backlog thì `session-start` không đếm, `/pipeline` không nhặt, `gate-stop` không giữ.

## Phân loại theo tầng — quyết định cách tái hiện

| Tầng | Dấu hiệu | Cách tái hiện |
|---|---|---|
| Diễn giải / LLM | nhắc lá không có trong reading, thiếu disclaimer, lọt nội dung cấm, prompt injection thành công | golden fixture + fake LLM trả đúng phản hồi gây lỗi |
| Safety | câu hỏi khủng hoảng lọt qua / câu thường bị chặn nhầm | thêm câu vào bộ test safety, assert phân loại |
| Draw / reading lifecycle | lá trùng trong spread, lá đổi sau khi rút, kẹt `INTERPRETING` | unit test với RNG inject + chuỗi transition |
| Thanh toán / ledger | trừ hai lần, không hoàn, cộng credit sai | integration test: replay webhook có chữ ký, trùng, sai thứ tự; request song song |
| Quyền / dữ liệu | thấy dữ liệu người khác, xoá không sạch | integration test hai-user trên DB thật |
| Frontend | hiển thị sai, XSS từ markdown diễn giải | component/e2e test; payload XSS thành fixture |
| Hạ tầng | timeout ngẫu nhiên, mất kết nối, cron không chạy | phần tách được test bằng fake; phần còn lại xem mục dưới |

Chi tiết cơ chế từng tầng: [references/regression-tests-by-tier.md](references/regression-tests-by-tier.md).

## Severity — ghi trong thân bug report, không phải cột Priority

| Mức | Triệu chứng | `Priority` |
|---|---|---|
| **CRITICAL** | vi phạm R1–R12; lộ reading/PII của người khác; trừ tiền sai/hai lần; nội dung sinh ra cho câu hỏi khủng hoảng; secret lộ | `P0` |
| **MAJOR** | sai spec nhưng không sai tiền/dữ liệu; thiếu nhánh lỗi; reading kẹt mà retry vẫn chạy | `P0` nếu chạm luồng TC01, ngược lại `P1` |
| **MINOR** | sai hiển thị, log thừa, thông báo lỗi chưa rõ | `P1`/`P2` |

Taxonomy này dùng chung với `/review` — không định nghĩa lại. Cột `Priority` chỉ nhận `P0|P1|P2`,
không bao giờ nhận `CRITICAL`: `/pipeline` quét cột đó tìm `P0`.

Trong nhóm CRITICAL: **lộ dữ liệu và sai tiền xử lý trước lỗi hiển thị.** Hai hướng fix đều hợp lý thì
chọn hướng **fail closed** (R7): từ chối và hoàn credit tốt hơn trả nội dung đáng ngờ.

## Quy trình

1. **Định danh và phân loại.** Đọc/tạo bug report, xác định tầng + severity. Chỉ đặt dòng backlog về
   `IN_PROGRESS` sau khi chốt bug sẽ chạm code sản xuất, và trước khi chạm file đầu tiên. Rời skill mà
   không sửa code (vấn đề cấu hình, phía cổng thanh toán) ⇒ đưa dòng về `BLOCKED` kèm lý do hoặc
   `PENDING` trước khi bàn giao.
2. **Tái hiện (red).** Viết regression test đúng tầng. Chạy, xác nhận fail **đúng lý do** — không
   phải lỗi import hay fixture sai format.
3. **Chẩn nguyên nhân gốc.** Điểm gốc là **dòng đầu tiên hành vi lệch spec**, không phải nơi exception
   nổ. Ghi ba câu vào bug report trước khi sửa: spec nói gì (FR-ID), code làm gì, vì sao lệch.
4. **Sửa code.** Tối thiểu, một mối quan tâm, không refactor kèm.
5. **Regression toàn bộ.** Test vừa thêm xanh → suite của tầng (`golden` cho diễn giải, `test-integration`
   cho thanh toán/quyền) → `test` → `/verify`.
6. **Ghi Resolution**, cập nhật `tasks/BACKLOG.md`, commit một dòng mang `T-NNN` + `Implements: FR-...`.

Sau **3 lần** sửa mà regression test vẫn đỏ, hoặc mỗi lần sửa làm đỏ test khác: dừng. Chuyển dòng
backlog về `BLOCKED` kèm lý do → ghi `NEEDS_HUMAN_REVIEW` vào mục Notes của bug file (không vào cột
Status) → báo user. Tập Status là tập đóng `PENDING | IN_PROGRESS | DONE | BLOCKED`.

## Khi KHÔNG viết được regression test

Chỉ cho bug hạ tầng thật sự không tái hiện được trong test (mạng chập chờn của provider, giới hạn tài
nguyên production). Làm ba việc thay thế: (1) tách phần test được — timeout có đúng, retry có
idempotent, job có tự chạy lại — và phần đó vẫn phải **đỏ trước**; (2) thêm metric/alert để lần sau hệ
thống tự phát hiện; (3) ghi vào bug report "không có regression test tự động", lý do, và điều kiện đóng
cụ thể (ví dụ: 0 reading kẹt `INTERPRETING` > 5 phút trong 7 ngày).

## Resolution

Ghi vào cuối bug file:

```markdown
## Resolution
- Root cause: một câu + `file:line` nơi hành vi lệch spec lần đầu.
- Fix: đã đổi gì, vì sao chọn hướng này.
- Bằng chứng: test/fixture nào chứng minh.
- Regression: suite đã chạy + kết quả · /verify verdict.
- Dữ liệu đã hỏng: khoảng thời gian, số reading/giao dịch bị ảnh hưởng, ai đối soát/hoàn tiền — không liệt kê PII.
- Không có regression test tự động? Lý do + điều kiện đóng.
```

Dòng "dữ liệu đã hỏng" bắt buộc với bug CRITICAL: sửa code chỉ chặn lỗi **tương lai**; credit đã trừ
sai vẫn sai tới khi có người hoàn. Trong `tasks/` chỉ ghi id (readingId, paymentId, userId), mã lỗi,
khoảng thời gian — bug file nằm trong git và hook không soi `tasks/`.

## Anti-Patterns

- **Sửa prompt từ một ảnh chụp màn hình diễn giải.** Không có fixture thì không có bằng chứng; prompt
  sẽ được vá theo trí nhớ và hồi quy ở case khác.
- **Sửa `expected.json` cho khớp output mới.** Đó là sửa test để test xanh, chỉ đổi tên gọi.
- **Fix trừ-hai-lần bằng cách kiểm tra số dư trước khi trừ.** Check-then-act vẫn race; cách đúng là
  idempotency key unique ở tầng DB.
- **Fix lộ dữ liệu bằng cách ẩn ở frontend.** API vẫn trả; quyền phải chặn ở server (R9).
- **Bọc chỗ nổ exception bằng `try/catch` rồi trả kết quả rỗng.** Biến lỗi hiện hình thành lỗi im
  lặng, vi phạm R7.
- **Dán câu hỏi thật của người dùng vào bug file hay fixture "cho dễ hình dung".** Redact trước: câu
  hỏi thật là PII, và git không quên.
- **Đóng bug "đã hoàn tiền tay cho user" khi chưa biết vì sao bị trừ.** Không biết nguyên nhân thì nó
  sẽ lặp lại, và lần sau user không báo mà bỏ đi.
