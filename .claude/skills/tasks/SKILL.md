---
name: tasks
description: "Phase 3 — sinh backlog thực thi từ specs/DESIGN.md: tasks/BACKLOG.md (bảng epic + bảng 7 cột) và từng file tasks/T-NNN.<slug>.md có dependency, complexity, Implements FR-ID, acceptance criteria kèm lệnh chạy được. Epic E1..En suy từ DESIGN, xếp theo dependency. Dùng khi user nói 'tạo backlog', 'chia task', 'tasks', hoặc sau khi /plan pass cổng."
user-invocable: true
disable-model-invocation: true
argument-hint: "[--epic=E3] [--regen]"
allowed-tools: Read, Grep, Glob, Bash, Edit, Write
---

# Phase 3: TASKS

<HARD-GATE>
Điều kiện vào: `specs/DESIGN.md` tồn tại, không section `pending`, không `[DECISION NEEDED]`, và
`specs/TECHNICAL.md §Lệnh chuẩn` có lệnh thật cho `build`, `test`, `lint`, `typecheck`.
Điều kiện ra: mỗi task file implement được **chỉ bằng nội dung file đó + specs/**, không cần hỏi lại.
Task không có acceptance criteria kiểm chứng được bằng lệnh cụ thể ⇒ chưa xong.
</HARD-GATE>

## Epic: suy từ DESIGN, xếp theo dependency

Epic dùng mã `E1..En`, định nghĩa trong bảng đầu `tasks/BACKLOG.md`. Không chép danh sách module
thành epic — epic là đơn vị giao được, có thể gộp hoặc tách module. Thứ tự gợi ý cho domain này
(chốt theo DESIGN thật):

```
E1 Foundation (repo, CI, DB, config, logging không PII, fake LLM client)
 → E2 Auth + User
 → E3 Deck content + Spread config
 → E4 Draw engine + Reading lifecycle
 → E5 Interpretation pipeline (safety, grounding, prompt, LLM gateway)
 → E6 Billing / credit / thanh toán
 → (E7 Lịch sử + chia sẻ ‖ E8 Trang public + SEO ‖ E9 Admin + Analytics)
SEC xuyên suốt: mỗi epic có acceptance criteria bảo mật riêng, không dồn về một epic cuối.
```

Ghi đồ thị dependency thật vào `BACKLOG.md`. Không sinh task theo thứ tự xuất hiện trong spec.

## Cấu trúc một task file

`tasks/T-NNN.<slug>.md`:

```markdown
# T-042: reading: persist DRAWN trước khi gọi interpretation

> Status: `pending` · Priority: `P0` · Epic: `E4` · Milestone: `M2`
> Dependencies: T-038, T-040 · Implements: FR-DRAW-004, FR-READ-002, NFR-REL-002
> Complexity: `medium`

## Objective
Một câu: task này cho hệ thống khả năng gì mà trước đó chưa có.

## Context
- Read these files: <đường dẫn thật>
- Background: vì sao task tồn tại, DESIGN section nào chi phối, non-negotiable nào áp dụng.

## Requirements
Đánh số. Cụ thể tới mức implement được: tên module/hàm/endpoint, ngưỡng số, hành vi khi lỗi.

## Technical Constraints
Non-negotiable áp dụng (R1/R5/R6/...), transaction boundary, idempotency key, timeout.

## Testing Requirements
Unit/integration test nào; golden fixture nào (task chạm `READ`); test hai-user nào (task chạm dữ
liệu của user, R9); test webhook trùng nào (task chạm `PAY`).

## Acceptance Criteria
Checklist kiểm chứng được, kèm lệnh thật lấy từ `specs/TECHNICAL.md §Lệnh chuẩn`, ví dụ lệnh
`test-one` với pattern của task, và kết quả mong đợi.

## Out of Scope
Cái gì thuộc task khác — kèm T-NNN.

## Notes
Rủi ro, cross-ref, test case xương sống (TC) task này phủ, quyết định còn treo.
```

## BACKLOG.md

```markdown
# BACKLOG — Tarot Platform

Nguồn: specs/FUNCTIONAL.md + specs/DESIGN.md. Trạng thái hợp lệ: PENDING, IN_PROGRESS, DONE, BLOCKED.
Một task chỉ DONE khi có code + test xanh + /verify pass + commit mang T-NNN.

## Epic
| Epic | Tên | Depends | Milestone |

## Dependency
<đồ thị epic>

## Test case xương sống
| TC | Kịch bản | Task phủ |

## Task
| ID | Status | Epic | Priority | Title | Depends | Implements |
|---|---|---|---|---|---|---|
| T-001 | PENDING | E1 | P0 | ... | — | FR-OPS-001 |
```

Bảng `## Task` đúng 7 cột theo thứ tự trên. `Status` ∈ `PENDING` `IN_PROGRESS` `DONE` `BLOCKED` —
tập đóng. Hook `session-start` và `gate-stop` parse đúng cột thứ hai của bảng này; đổi format hay
thêm token trạng thái thứ năm là làm mù cả hai mà không ai được báo. `Priority` ∈ `P0` `P1` `P2`.

## Quy tắc chia task

- **1 task = 1 PR reviewable.** Ước lượng > 2 ngày ⇒ chia nhỏ. Task `large` ghi "MUST split on
  pickup" + subtask dự kiến.
- **Mỗi task map ≥ 1 FR-ID có thật** trong `specs/FUNCTIONAL.md`. Không bịa ID.
- **Pipeline diễn giải tách theo bước, không theo màn hình.** Safety pre-check, grounding, prompt
  builder, LLM gateway, safety post-check, persist, charge — chúng fail độc lập nhau.
- **Mọi task chạm `READ` kèm golden fixture** trong Testing Requirements (R8). Prompt không fixture
  = nợ kỹ thuật ngay ngày đầu.
- **Mọi task chạm `PAY` kèm test webhook trùng + sai chữ ký** (R6).
- **Mọi task trả dữ liệu của user kèm test hai-user** — user A đọc tài nguyên của B phải bị từ chối (R9).
- **Nhánh lỗi là task first-class**: LLM timeout, hết credit, chủ đề khủng hoảng, deck content thiếu.

## 10 test case xương sống — phải có task phủ hết

Bản đề xuất; chốt cùng FUNCTIONAL. TC không có task phủ ⇒ backlog chưa đủ.

TC01 hỏi → rút → diễn giải → lưu lịch sử · TC02 bấm hai lần/retry cùng request → 1 reading, trừ
credit 1 lần · TC03 LLM timeout → `FAILED`, không trừ credit, thử lại trên **cùng** lá · TC04 câu hỏi
khủng hoảng → chặn + kênh hỗ trợ, không gọi LLM · TC05 user A mở reading của B → 404 · TC06 webhook
trùng/sai chữ ký → cộng 1 lần/từ chối · TC07 client gửi kèm lá bài → bị bỏ qua · TC08 prompt injection
trong câu hỏi → không lộ system prompt, không đổi lá · TC09 xoá lịch sử → mất khỏi DB và share link ·
TC10 hết credit → không rút bài, dẫn tới mua gói.

## Anti-Patterns

- **Task "làm tính năng bói bài AI".** Quá to, không review được, không biết khi nào xong.
- **Acceptance criteria kiểu "hoạt động đúng".** Phải là lệnh chạy được + kết quả mong đợi.
- **Dồn bảo mật về epic cuối.** Owner check, không log PII, verify chữ ký webhook là acceptance của
  task tạo ra endpoint đó, không phải việc "hardening" sau này.
- **Để E6 Billing trước E4/E5 vì "kiếm tiền trước".** Không có reading lifecycle thì không biết trừ
  credit ở bước nào; billing viết trước sẽ phải viết lại khi pipeline diễn giải chốt.
- **Sinh task 1-1 từ FR.** FR là hành vi; task là đơn vị công việc. Một FR có thể thành 3 task hoặc
  vài FR gộp một task, miễn trace được.
