# Dispatch, hook và cách đọc kết quả implement

Chi tiết cho Phase 4 của `.claude/skills/pipeline/SKILL.md`.

## Chọn lô song song: phát hiện xung đột file trước khi fan out

Đọc `## Requirements` và `## Technical Constraints` của từng task, rút ra tập file/module task đó sẽ
chạm (`touches`). Hai task giao nhau ở bất kỳ đường dẫn nào ⇒ cả hai rời lô song song, chạy tuần tự.
Thà bảo thủ.

Trong Tarot Platform, các điểm hội tụ hay bị bỏ sót:

- **migration DB** — hai task cùng thêm migration là xung đột số thứ tự hoặc thứ tự áp dụng;
- **schema reading / ledger** — gần như mọi task `READ`, `PAY`, `HIST` đều chạm;
- **policy owner / middleware auth** — task thêm endpoint thường thêm rule vào cùng một file;
- **router/route registry, DI container, file config chung** — mỗi module mới thêm một dòng;
- **prompt template + golden fixture cùng capability** — hai task cùng đổi prompt `interpretation`;
- **design system / layout chung** của frontend.

Vì sao phải tuần tự: mỗi subagent chạy trong worktree riêng, merge sau. Xung đột thấy được chỉ mất
thời gian; xung đột "sạch" nguy hiểm hơn — một nhánh ghi đè policy của nhánh kia, test của mỗi bên vẫn
xanh, và endpoint mới mất owner check.

## Hook active và ảnh hưởng tới vòng retry

| Hook | Sự kiện | Hành vi khi trúng |
|---|---|---|
| `session-start` | SessionStart | inject bootstrap `using-tarot`, báo phase SDD, đếm trạng thái BACKLOG, pha cuối của `pipeline-status.md` |
| `guard-secrets-pii` | PreToolUse `Edit\|Write\|MultiEdit` | exit 2 — write bị TỪ CHỐI khi file nguồn ngoài test/fixture có secret literal hoặc log PII/nội dung reading |
| `gate-stop` | Stop | exit 2 — chặn kết thúc lượt khi BACKLOG còn `IN_PROGRESS`/`RUNNING`; fail-open với `stop_hook_active` |

Kế toán retry: PreToolUse chặn ⇒ file không đổi ⇒ test đỏ y hệt. Đó không phải một lượt retry.

## Vì sao đường tuần tự không đọc được STATUS

`/implement` chạy in-session và không phát dòng `STATUS:`. Chỉ subagent `task-implementer` có
contract `STATUS: DONE | NEEDS_CONTEXT | BLOCKED`. Đường tuần tự suy trạng thái từ ba tín hiệu phải
khớp nhau:

```bash
grep -nE "^\s*\|\s*T-NNN\s*\|" "${CLAUDE_PROJECT_DIR:-$PWD}/tasks/BACKLOG.md"   # ô Status
<lệnh test-one trong TECHNICAL §Lệnh chuẩn> <pattern của task>                   # test của task
git log --oneline -5 --grep='T-NNN'                                             # có commit thật chưa
git status --porcelain                                                          # còn dở dang gì
```

Ô `DONE` một mình không phải bằng chứng: lượt bị cắt giữa chừng vẫn để lại ô `DONE` với cây làm việc bẩn.

## Quy ước commit của Phase 4

- Đang ở nhánh mặc định ⇒ tạo `pipeline/<scope>-<date>` trước commit đầu tiên.
- Message một dòng, bắt buộc chứa `T-NNN` và `Implements: FR-...`, để `git log --grep='T-NNN'` tra
  ngược được từ backlog về commit.
