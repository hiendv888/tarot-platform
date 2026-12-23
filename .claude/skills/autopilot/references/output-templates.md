# Autopilot — mẫu output

Mọi con số dưới đây là **minh hoạ**. Báo cáo thật đếm từ `tasks/BACKLOG.md` và verdict thật.

## STOP #1 — chốt spec

```
STOP #1 — chốt spec
  FR: 96 (DRAW 9 · READ 18 · PAY 14 · ...) · NFR: 27 · BR: 8
  Non-negotiable: R1–R12 — đề xuất sửa R3 (thêm "không dự đoán thai sản"), bỏ R12? (cần xác nhận)
  [ASSUMED] cần xác nhận: 6 (liệt kê từng điểm, kèm FR-ID)
  Mâu thuẫn nguồn đã gỡ: 2 (chỗ nào, chọn gì)
  Câu hỏi mở: 3
Tiếp tục sang /plan? Hoặc sửa spec trước.
```

## STOP #2 — dữ liệu/credential bên ngoài

```
STOP #2 — cần dữ liệu bên ngoài trước epic E3 (Deck content) và E6 (Billing)
  Deck content : CHƯA CÓ — cần ý nghĩa 78 lá (xuôi/ngược, tiếng Việt) đã duyệt, theo DESIGN §2
  LLM key      : có trong .env local (không in giá trị)
  Payment      : CHƯA CÓ — cần credential sandbox <provider> + webhook secret
  Safety set   : CHƯA DUYỆT — 40 câu đề xuất ở tasks/T-055, chờ chủ dự án xác nhận nhãn
Task BLOCKED: T-031, T-032 (deck) · T-071..T-074 (billing). Phần còn lại của E3/E6 vẫn chạy bằng fixture.
```

## `--dry-run`

In: đường đi sẽ chọn và vì sao · `--from` suy ra từ nguồn nào · epic theo thứ tự build · hai STOP rơi
vào đâu · ước lượng khối lượng (ghi rõ là ước lượng).

## Báo cáo cuối

```
AUTOPILOT — BÁO CÁO
Nguồn    : docs/yeu-cau-tarot_v1.pdf + INPUT 2026-12-23
Spec     : 96 FR · 27 NFR · 8 BR · R1–R12 đã chốt
Backlog  : 74 task · 9 epic
Xong     : E1 E2 E4
Chờ      : E5 — phụ thuộc E3 đang blocked
Blocked  : E3 — thiếu deck content đã duyệt; chủ dự án gỡ
           E6 — thiếu credential sandbox thanh toán; chủ dự án gỡ
Verify   : PASS 3 epic · WARN 0 · FAIL 0
Review   : 0 CRITICAL · 4 MAJOR · 9 MINOR → sinh T-075..T-078
Backlog  : 0 IN_PROGRESS (Bước T đã đóng) · 41 PENDING
```

Epic phụ thuộc epic `Blocked` ở `Chờ`, không ở `Xong`. Mỗi dòng `Blocked` nêu lý do **và ai gỡ**.
