# SRS — TECHNICAL

> Stack chưa có nguồn thì ghi `[DECISION NEEDED]` + phương án, để `/plan` chốt. Không bịa.

## 1. Lựa chọn công nghệ

| Hạng mục | Lựa chọn | Lý do | Phương án đã loại |
|---|---|---|---|
| Frontend | <...> | <...> | <...> |
| Backend/API | <...> | <...> | <...> |
| Database | <...> | <...> | <...> |
| Cache/queue | <...> | <...> | <...> |
| LLM provider + model | <...> | <...> | <...> |
| Thanh toán | <...> | <...> | <...> |
| Auth | <...> | <...> | <...> |
| Hosting/deploy | <...> | <...> | <...> |

## 2. Cấu trúc thư mục

```
<cây thư mục ứng dụng — module nào nằm ở đâu>
```

## Lệnh chuẩn

Nguồn duy nhất cho mọi skill. Đổi lệnh thì đổi ở đây, không sửa skill. Ô chưa có ghi `TBD`.

| Tên | Lệnh | Ghi chú |
|---|---|---|
| install | `TBD` | |
| dev | `TBD` | chạy local |
| build | `TBD` | `/verify` check 1 |
| typecheck | `TBD` | `/verify` check 2 |
| lint | `TBD` | `/verify` check 2 |
| test | `TBD` | unit, chạy offline — `/verify` check 3 |
| test-integration | `TBD` | DB thật — `/verify` check 3 |
| coverage | `TBD` | xuất báo cáo coverage |
| golden | `TBD` | golden test diễn giải — `/verify` check 4 |
| e2e | `TBD` | smoke luồng chính — `/verify` check 7 |
| migrate | `TBD` | migration DB |
| test-one | `TBD <pattern>` | chạy test theo tên/pattern — dùng trong `/implement` |

## Golden test

Đường dẫn fixture: `<tests/golden/<capability>/<case>/>`. Mỗi case gồm `input.json` (spread, lá đã
rút, câu hỏi đã redact, locale), `llm-response.json` (phản hồi ghi lại hoặc dựng tay cho fake LLM
client), `expected.json` (assertion: cấu trúc, mỗi lá được nhắc, disclaimer, không khẳng định cấm),
`meta.json` (prompt version, model, nguồn). Golden test không gọi LLM thật.

Không có thành phần LLM trong scope → ghi rõ "Không áp dụng" ở đây; `/verify` check 4 được SKIPPED.

## 3. Data model (mức SRS)

<Thực thể chính + quan hệ. Chi tiết schema thuộc DESIGN.md.>

## 4. Tích hợp bên ngoài

| Hệ thống | Mục đích | Contract/tài liệu | Sandbox/credential |
|---|---|---|---|

## 5. Môi trường

| Môi trường | URL | Ghi chú |
|---|---|---|
