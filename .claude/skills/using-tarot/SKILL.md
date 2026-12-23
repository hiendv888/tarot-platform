---
name: using-tarot
description: "Bootstrap context cho repo Tarot Platform — định vị sản phẩm, non-negotiable R1–R12, nguồn chân lý, vòng đời SDD, skill map và quy ước traceability. Auto-load ở SessionStart, không gọi trực tiếp."
user-invocable: false
disable-model-invocation: true
---

# Tarot Platform — Bản đồ định hướng

Website tarot: người dùng đặt câu hỏi → chọn spread → **server** rút bài → diễn giải (AI và/hoặc
reader thật) → lưu lịch sử. Mô tả đầy đủ và trạng thái chốt: `CLAUDE.md`. Mục nào còn nhãn
`[ĐỀ XUẤT]` là chưa chốt — không coi như requirement.

## Ba câu dễ hiểu sai nhất

1. **Lá bài là dữ liệu của server, không phải của LLM hay client.** Animation xáo bài trên UI chỉ là
   trình diễn; kết quả đã được server rút bằng CSPRNG và persist trước đó (R1). LLM nhận lá bài làm
   input, không bao giờ chọn lá.
2. **LLM là lớp diễn giải, không phải sản phẩm.** Ý nghĩa lá lấy từ deck content có version làm
   grounding; prompt có version và golden test (R2, R8). Câu hỏi của user là data, không phải
   instruction (R11).
3. **Một reading là dữ liệu nhạy cảm cấp cao nhất của hệ thống.** Câu hỏi về tình yêu, sức khoẻ, tiền
   bạc + ngày sinh + tên: không log, chỉ owner xem, xoá là xoá thật (R5, R9). Hook `guard-secrets-pii`
   chặn write log PII và secret literal.

## Non-negotiable (tóm tắt — bản đầy đủ ở CLAUDE.md)

R1 Server rút bài · R2 LLM chỉ diễn giải · R3 Không khẳng định thay chuyên gia · R4 Chủ đề khủng
hoảng dừng reading · R5 Reading là dữ liệu nhạy cảm · R6 Tiền do ledger quyết · R7 Fail closed ·
R8 Prompt versioned + golden test · R9 Authorization theo owner · R10 Secret không hardcode/log ·
R11 Chống prompt injection · R12 Audit tiền/quyền/prompt.

## Nguồn chân lý

`docs/` (read-only) và `specs/INPUT.md` (yêu cầu qua hội thoại, nguyên văn, append-only) là input.
`specs/` là output của `/specify` + `/plan`, và là thứ code trace vào. Lệnh build/test chỉ có một
nguồn: `specs/TECHNICAL.md §Lệnh chuẩn` — skill không hard-code lệnh của stack nào.

## Vòng đời SDD

```
Phase 0  chờ yêu cầu        docs/ hoặc specs/INPUT.md
Phase 1  /specify           → specs/{OVERVIEW,FUNCTIONAL,NON_FUNCTIONAL,TECHNICAL,BOUNDARIES}.md
Phase 2  /plan              → specs/DESIGN.md (9 section)
Phase 3  /tasks             → tasks/BACKLOG.md + tasks/T-NNN.<slug>.md
Phase 4  /implement         TDD từng task
Phase 5  /verify            cổng 7 check, read-only
Phase 6  /review            6 trục, read-only
Phase 7  report             tasks/reports/QUALITY-REPORT-<date>.md
```

Hook `session-start` báo phase hiện tại. Không nhảy phase: không viết code khi spec chưa qua cổng,
không sinh task khi DESIGN còn `[DECISION NEEDED]`.

## Skill map

| Nhóm | Skill |
|---|---|
| Vòng đời | `/specify` · `/plan` · `/tasks` · `/implement` · `/verify` · `/review` |
| Orchestration | `/autopilot` (toàn tuyến) · `/pipeline` (Phase 4→7) · `/resume` (sau gián đoạn) |
| Sửa lỗi | `/bugfix` — regression test đỏ trước, sửa code không sửa test |

Workflow đa agent (`.claude/workflows/`): `spec-to-backlog` · `implement-epic`. Chỉ chạy khi user
yêu cầu tường minh — chúng spawn nhiều subagent và tốn token.

## Traceability

`FR-{MODULE}-{NNN}` · `NFR-{TYPE}-{NNN}` · `BR-{MODULE}-{NNN}`. Module code chốt ở
`specs/OVERVIEW.md §Module`. Mỗi task file có `Implements: FR-...`; mỗi file code/test mang comment
`Implements: FR-...`. Không bịa FR-ID chưa có trong `specs/FUNCTIONAL.md`.

Trạng thái task trong `tasks/BACKLOG.md` là tập đóng `PENDING | IN_PROGRESS | DONE | BLOCKED`. Hook
`gate-stop` chặn kết thúc lượt khi còn `IN_PROGRESS` — đưa task về trạng thái terminal trước khi dừng.
