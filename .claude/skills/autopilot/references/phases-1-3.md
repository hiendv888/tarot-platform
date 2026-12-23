# Autopilot — Phase 1-3: chọn đường và ba cổng

Chi tiết cho `.claude/skills/autopilot/SKILL.md`. Ngưỡng ở đây là ngưỡng thật.

## Hai đường

| | Workflow `spec-to-backlog` | Skill tuần tự |
|---|---|---|
| Phủ | Phase 1 + 2 + 3 (có phase Design + 2 lens phản biện) | Phase 1, 2, 3 |
| Gọi | Workflow tool, chạy **nền**, trả Run ID ngay | `/specify` → `/plan` → `/tasks` |
| Cách chạy | scope module → SRS song song → merge → design → epic → backlog song song | ba lượt, user thấy từng bước |
| Cái giá | đổ ra toàn bộ SRS + backlog một nhát, review rất nặng; ~15–25 subagent | chậm, chốt được từng lớp |
| Không làm được | vòng làm rõ với chủ dự án, chốt R1–R12 | — |
| Chọn khi | `--autonomous` **và** `--from=specify` **và** `specs/`, `tasks/` rỗng | mọi trường hợp còn lại |

Workflow không hỏi được chủ dự án giữa chừng. Mọi điểm nó tự quyết thành `[ASSUMED]`; sau khi nó chạy
xong, autopilot vẫn phải trình danh sách `[ASSUMED]` + R1–R12 cho chủ dự án trước khi build — `--autonomous`
cho phép tự quyết, không cho phép giấu.

## Preflight trước khi gọi workflow

Thiếu một dòng thì không gọi.

```bash
git rev-parse --is-inside-work-tree
ls docs/ specs/INPUT.md                         # có nguồn yêu cầu
[ -z "$(ls -A specs/ tasks/ 2>/dev/null | grep -vE '^(\.gitkeep|INPUT\.md|reports)$')" ]   # workflow GHI ĐÈ
git status --short                              # phải sạch — đó là bản khôi phục duy nhất
```

Chờ workflow kết thúc rồi mới chạy GATE 1→2 — cổng đọc file chưa ghi xong sẽ pass nhầm.

## GATE 1→2

- 5 file spec lõi tồn tại, populated, không còn placeholder template.
- Mọi FR dùng EARS + Given/When/Then; không còn `[NEEDS CLARIFICATION]`.
- `CLAUDE.md` không còn `[ĐỀ XUẤT]` ở non-negotiable và module code.
- R1–R12 mỗi rule truy ra ≥ 1 FR/NFR và ≥ 1 dòng `BOUNDARIES.md`.

Fail ⇒ `/specify --module=<MÃ>`. Ghi `FAIL` vào `pipeline-status.md` trước khi kết thúc lượt: phiên sau
thấy `FUNCTIONAL.md` tồn tại sẽ suy là cổng đã pass nếu không có dòng đó.

## GATE 2→3

- `specs/DESIGN.md` đủ 9 section, 0 `pending`, 0 `[DECISION NEEDED]`.
- `TECHNICAL.md §Lệnh chuẩn`: `build`, `test`, `lint`, `typecheck` có lệnh thật.
- DESIGN §1 chốt ba quyền sở hữu: chỉ `DRAW` sinh lá, chỉ `PAY` ghi ledger, chỉ `READ` gọi LLM. Thiếu
  là hỏng kiến trúc, không phải hỏng một task.

## GATE 3→4 (hard stop)

- Mọi FR `Must` map tới ≥ 1 task.
- TC01..TC10 đều có task phủ.
- Dependency giữa task acyclic.
- BACKLOG đúng bảng 7 cột `ID | Status | Epic | Priority | Title | Depends | Implements`.

Fail là dừng thật: sửa Phase 3 rồi chạy lại cổng, tối đa 2 lần. Không "bổ sung trong lúc implement".
