# SRS — OVERVIEW

> Nguồn: <docs/... · INPUT YYYY-MM-DD> · Cập nhật: <YYYY-MM-DD>

## 1. Vấn đề

<Người dùng đang gặp gì, vì sao giải pháp hiện có chưa đủ. 3–6 câu, không marketing.>

## 2. Sản phẩm

<Sản phẩm làm gì, cho ai, giá trị cốt lõi. Luồng chính một dòng: hỏi → spread → rút → diễn giải → lưu.>

## 3. Scope

| IN | OUT (kèm lý do) |
|---|---|
| <...> | <...> |

## 4. Actor

| Actor | Mô tả | Quyền chính |
|---|---|---|
| Khách vãng lai | <...> | <...> |
| Người dùng đã đăng ký | <...> | <...> |
| Reader (nếu có `RDR`) | <...> | <...> |
| Admin / nội dung | <...> | <...> |
| Hệ thống bên ngoài | LLM provider, cổng thanh toán, email | <...> |

## 5. Module

| Code | Tên | Trong scope | Ghi chú |
|---|---|---|---|
| <AUTH> | <...> | <Có/Không> | <...> |

Chỉ dùng code trong bảng này cho `FR-{MODULE}-{NNN}`.

## 6. Glossary

| Thuật ngữ | Định nghĩa trong hệ thống |
|---|---|
| Deck | <...> |
| Spread | <...> |
| Reading | <...> |
| Deck content | <ý nghĩa lá có version, dùng làm grounding cho diễn giải> |
| Credit | <...> |

## 7. Context diagram

```mermaid
flowchart LR
  U[Người dùng] --> W[Web]
  W --> API[API]
  API --> LLM[(LLM provider)]
  API --> PAY[(Cổng thanh toán)]
```

## 8. Ràng buộc

<Pháp lý (Nghị định 13/2023 về dữ liệu cá nhân…), ngân sách, thời hạn, đội ngũ, hạ tầng có sẵn.>

## 9. Giả định chờ xác nhận

| # | Giả định `[ASSUMED]` | Lý do | FR/NFR bị ảnh hưởng |
|---|---|---|---|
| A1 | <...> | <...> | <...> |
