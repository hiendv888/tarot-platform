---
name: plan
description: "Phase 2 — thiết kế kiến trúc Tarot Platform từ specs/ và ghi specs/DESIGN.md đủ 9 section: kiến trúc + ranh giới module, data model, state machine reading/thanh toán, draw engine, interpretation pipeline (LLM + safety), billing/entitlement, API + auth, frontend, error handling + vận hành. Chốt stack còn [DECISION NEEDED] và điền §Lệnh chuẩn. Dùng khi user nói 'thiết kế kiến trúc', 'plan', hoặc sau khi /specify pass cổng."
user-invocable: true
disable-model-invocation: true
argument-hint: "[--section=1..9] [--revise]"
allowed-tools: Read, Grep, Glob, Bash, Edit, Write, AskUserQuestion
---

# Phase 2: PLAN

<HARD-GATE>
Điều kiện vào: `specs/FUNCTIONAL.md`, `NON_FUNCTIONAL.md`, `TECHNICAL.md`, `BOUNDARIES.md` tồn tại,
đã populate, không còn `[NEEDS CLARIFICATION]`, và `CLAUDE.md` không còn `[ĐỀ XUẤT]` ở non-negotiable.
Thiếu → STOP, chạy `/specify`.
Điều kiện ra: `specs/DESIGN.md` đủ 9 section, không section nào `pending`, không còn
`[DECISION NEEDED]`; `specs/TECHNICAL.md §Lệnh chuẩn` không còn ô `TBD` cho `build`, `test`, `lint`,
`typecheck`. KHÔNG gọi `/tasks` hay viết code khi chưa đạt.
</HARD-GATE>

## Chốt stack trước khi viết section

Ô nào trong `TECHNICAL.md §1` còn `[DECISION NEEDED]`: đề xuất 2 phương án + tiêu chí chọn (đội ngũ
quen gì, SEO, chi phí hosting, hệ sinh thái thanh toán Việt Nam, streaming LLM) rồi hỏi chủ dự án.
Chốt xong mới ghi `§Lệnh chuẩn` — lệnh bịa trước khi có stack sẽ làm `/verify` báo xanh giả.

## 9 section bắt buộc của DESIGN.md

### 1. Kiến trúc tổng thể và ranh giới module
Mermaid flowchart các thành phần (web, API, worker, DB, cache, LLM provider, cổng thanh toán). Bảng
module: được phép gọi module nào, cấm gọi module nào. Chốt ngay: **chỉ module `DRAW` sinh lá bài**;
**chỉ module `PAY` ghi ledger**; **chỉ module `READ` gọi LLM gateway**. Module khác cần thì gọi qua
interface của module chủ, không truy vấn thẳng bảng của nó.

### 2. Data model
ERD Mermaid. Chốt rõ:
- `reading` + `reading_card`: immutable sau `DRAWN` (lá, vị trí, chiều, deck content version);
  phần diễn giải là bản ghi riêng có `prompt_version`, `model`, trạng thái.
- Ledger credit: append-only, mỗi entry có `idempotency_key` unique; số dư là phép tính hoặc
  snapshot có kiểm chứng, không phải cột `balance` sửa trực tiếp.
- Cột chứa PII/nội dung reading: mã hoá at-rest hay không, bằng gì; quyền truy cập ở tầng nào.
- Xoá lịch sử: hard delete hay crypto-shredding; share link bị vô hiệu thế nào; backup xử lý ra sao.
- Index cho truy vấn theo `(user_id, created_at)`; unique key chống trùng.

### 3. State machine
Mermaid `stateDiagram-v2` cho (a) reading: `CREATED → DRAWN → INTERPRETING → COMPLETED` với nhánh
`FAILED`, `BLOCKED_SAFETY`, retry diễn giải trên **cùng** lá đã rút; (b) payment/order: `PENDING →
PAID | FAILED | EXPIRED | REFUNDED`; (c) subscription nếu có. Mỗi transition ghi trigger, ai được phép
kích hoạt, timeout và hành vi khi timeout, tác động lên ledger.

### 4. Draw engine
CSPRNG nào; deck/spread là config có version; xác suất lá ngược; vì sao client không thể ảnh hưởng
kết quả; lưu gì để audit (thời điểm, version config — không cần lộ seed). Thứ tự: rút → persist →
trả lá cho UI diễn animation (R1).

### 5. Interpretation pipeline
Từng bước, mỗi bước có input/output và hành vi khi lỗi:
`safety pre-check (R4) → grounding deck content (R2) → build prompt có version (R8) → LLM gateway
(timeout, retry, streaming) → safety post-check (R3) → persist → charge`. Chốt: prompt lưu ở đâu và
version thế nào; chống prompt injection (R11): câu hỏi đặt ở vị trí data, có delimiter, không bao giờ
nối vào system prompt; fake LLM client cho test; cache; trần chi phí (NFR-COST) và hành vi khi chạm.

### 6. Billing và entitlement
Mô hình (credit, subscription, hay cả hai); điểm trừ credit nằm ở đâu trong pipeline section 5 và
vì sao (trừ trước rồi hoàn, hay giữ chỗ rồi chốt); webhook: verify chữ ký, dedup, xử lý đến sai thứ
tự; đối soát với cổng thanh toán; hoàn tiền. Mọi thay đổi ledger có audit (R12).

### 7. API surface và auth
Bảng endpoint (method, path versioned, auth, owner check, rate limit, idempotency key). AuthN dùng
gì, session/token sống bao lâu; CSRF; CORS. Owner check thực hiện ở đâu để không endpoint nào quên
(R9) — middleware/policy chung, không viết tay từng handler.

### 8. Frontend
Chiến lược render theo loại trang (SSG/ISR cho trang ý nghĩa lá và blog — SEO; SSR/CSR cho luồng
reading). State management, streaming hiển thị diễn giải, animation rút bài và perf budget, i18n,
a11y, design system. Trang nào cần đăng nhập.

### 9. Error handling, quan sát và vận hành
Bảng: lỗi → phát hiện ở đâu → hành vi hệ thống → user thấy gì → có trừ/hoàn credit không → alert
không. Logging không PII (field nào được log), metric (reading/phút, tỉ lệ FAILED, latency LLM, chi
phí LLM, webhook lỗi), alert ngưỡng, topology deploy, backup và khôi phục, migration DB.

## Quy tắc thiết kế

- Mọi quyết định ghi **lý do và phương án đã loại**, không chỉ kết luận.
- Mỗi section trace ngược tới FR/NFR. Section không phục vụ requirement nào ⇒ over-engineering.
- Diagram bằng Mermaid, không ASCII art.
- Chưa quyết được: `[DECISION NEEDED]` + 2 phương án + tiêu chí, không im lặng chọn bừa.

## Anti-Patterns

- **Lưu reading một lần sau khi LLM trả xong.** LLM timeout là mất luôn lá đã rút; user bấm lại
  được bộ lá khác — vừa vi phạm R1 vừa mở đường "rút đến khi ra lá đẹp".
- **Cột `credits` trên bảng `users` cộng trừ trực tiếp.** Hai request song song hoặc webhook trùng là
  lệch số dư, và không còn dấu vết để đối soát. Ledger append-only + idempotency key.
- **Nối câu hỏi của user vào system prompt.** Prompt injection lộ system prompt hoặc ép đổi lá
  (R11). Câu hỏi là data, nằm trong khối có delimiter.
- **Safety check chỉ bằng instruction trong prompt.** "Nếu câu hỏi về tự hại thì từ chối" không
  phải cơ chế; R4 cần bước phân loại chạy trước LLM, có test.
- **Owner check viết tay trong từng handler.** Endpoint thứ 20 sẽ quên. Policy chung ở tầng truy cập
  dữ liệu (R9).
- **Một kiểu render cho mọi trang.** CSR toàn bộ giết SEO của trang ý nghĩa lá; SSR toàn bộ cho luồng
  reading streaming thì phức tạp vô ích.
- **Thiết kế marketplace reader "cho sau này" khi `RDR` ngoài scope.** Một interface diễn giải là đủ;
  không dựng booking, payout trước khi có requirement.
