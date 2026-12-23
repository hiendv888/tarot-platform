---
name: resume
description: "Tiếp tục phiên làm việc Tarot Platform bị gián đoạn (context limit, compact, crash): dựng lại trạng thái từ pipeline-status.md, tasks/BACKLOG.md, git log, kết quả test và specs/; điều tra task IN_PROGRESS mồ côi; phát hiện rác giữa chừng (worktree bỏ lửng, golden case thiếu file, file nguồn viết dở, migration chưa áp dụng) rồi chọn đúng điểm tiếp tục. Dùng khi user nói 'resume', 'tiếp tục chỗ dở', 'làm tiếp', 'phiên trước bị đứt', hoặc ngay sau compact."
user-invocable: true
disable-model-invocation: false
argument-hint: "[--from=specify|plan|tasks|implement] [T-NNN] [--status-only]"
allowed-tools: Read, Grep, Glob, Bash, Edit, Write, Skill, TodoWrite
---

# Resume: tiếp tục phiên bị gián đoạn

`/resume` dựng lại trạng thái, đóng sổ `tasks/BACKLOG.md`, rồi **bàn giao**. Nó tự gọi `/implement`
cho task phân loại "hoàn thành nốt"; còn `/specify`, `/plan`, `/tasks`, `/pipeline` chỉ in ra làm
khuyến nghị — chúng ghi đè `specs/` hoặc kéo hàng chục task, quyết định đó thuộc về user.

<HARD-GATE>
1. Bước 1–4 read-only. KHÔNG ghi file nào trước khi tóm tắt Bước 4 đã in — user phải có cơ hội veto.
2. Trạng thái suy ra từ file và git, KHÔNG từ trí nhớ hay bản tóm tắt sau compact.
3. Mọi task `IN_PROGRESS` phải về terminal (`DONE`/`PENDING`/`BLOCKED`) trong lượt này, dựa trên bằng
   chứng. `gate-stop` chỉ chặn lần kết thúc đầu; thoát ở lần thứ hai là cố ý bỏ cổng.
4. Không re-run pha đã DONE, không re-implement task đã DONE. Đọc lại thì luôn được.
5. `--status-only` là ngoại lệ duy nhất của điều 3: dừng sau Bước 4, không ghi file, và nói thẳng với
   user rằng `gate-stop` vẫn chặn nếu backlog còn `IN_PROGRESS`.
</HARD-GATE>

Lệnh build/test lấy từ `specs/TECHNICAL.md §Lệnh chuẩn` theo tên. Bảng chưa có (đang ở Phase 0–2) thì
bỏ phần build/test, ghi `SKIPPED — chưa có §Lệnh chuẩn`.

## Argument

| Cờ | Nghĩa |
|---|---|
| (rỗng) | chạy đủ Bước 1–6 |
| `--from=specify\|plan\|tasks\|implement` | bỏ phần suy phase ở Bước 1. KHÔNG bỏ Bước 2–5 |
| `T-NNN` | Bước 2 chỉ điều tra task này; Bước 3 vẫn quét toàn repo |
| `--status-only` | dừng sau Bước 4, không ghi file |

Giá trị `--from=` lạ (`--from=verify`) thì hỏi lại; tiếp một lượt `/pipeline` dở là việc của
`/pipeline --resume`.

## Bước 1 — Dựng lại trạng thái

Đọc theo thứ tự; nguồn sau chỉ xác nhận hoặc bác bỏ nguồn trước.

| # | Nguồn | Suy ra |
|---|---|---|
| 1 | `pipeline-status.md` | pha cuối của một lượt `/pipeline`, cả cột `Status` lẫn `Gate`. Không có thì bỏ qua |
| 2 | `tasks/BACKLOG.md` | task nào ở trạng thái nào |
| 3 | `git log` + `git status` + `git worktree list` | việc đã hạ cánh vs. còn trong working tree / worktree khác |
| 4 | kết quả `build` + `test` | baseline xanh hay đỏ |
| 5 | `specs/`, `docs/`, `specs/INPUT.md` | phase SDD khi chưa có backlog |

```bash
tail -20 pipeline-status.md 2>/dev/null || echo "không có pipeline-status.md"
sed -n '1,80p' tasks/BACKLOG.md 2>/dev/null || echo "không có tasks/BACKLOG.md"
grep -nE '^\s*\|[^|]*\|\s*(IN[_ -]?PROGRESS|RUNNING|BLOCKED)\b' tasks/BACKLOG.md 2>/dev/null
git log --oneline -10; git status --porcelain; git stash list; git worktree list
ls specs/ docs/ 2>/dev/null
```

| Điều kiện | Phase | Điểm tiếp tục |
|---|---|---|
| `docs/` rỗng (trừ README) và không có `specs/INPUT.md` | 0 | chờ chủ dự án đưa yêu cầu |
| có nguồn, `specs/FUNCTIONAL.md` chưa có hoặc còn placeholder | 1 | `/specify` |
| `CLAUDE.md` còn `[ĐỀ XUẤT]` ở non-negotiable | 1 | `/specify` (chốt R1–R12) |
| FUNCTIONAL có, `specs/DESIGN.md` chưa có | 2 | `/plan` |
| DESIGN có, BACKLOG chưa có | 3 | `/tasks` |
| BACKLOG có task | 4+ | xem Bước 6 |

Phiên đứt giữa workflow `implement-epic` không để lại `IN_PROGRESS` nào (subagent bị cấm chạm
BACKLOG). Dấu vết duy nhất là git worktree — nên `git worktree list` thuộc Bước 1.

## Bước 2 — Task IN_PROGRESS: điều tra trước khi kết luận (read-only)

Một dòng `IN_PROGRESS` không có nghĩa là có việc đang chạy — không process nào sống qua compact. Đó là
hiện trường bỏ lại. Với từng `T-NNN`:

```bash
sed -n '1,40p' tasks/T-NNN.*.md
git log --oneline -10 --all --grep='T-NNN'
git status --porcelain                                  # tracked + untracked
git ls-files --others --exclude-standard                # file MỚI chưa add — git diff mù với chúng
<lệnh build>; <lệnh test-one> <pattern của task>
```

| Bằng chứng | Phân loại | Kết luận (thực thi ở Bước 5) |
|---|---|---|
| code + test có, test pass, `/verify` scope task PASS | đã xong, chưa cập nhật sổ | `DONE`, không viết lại dòng nào |
| code/test dở, build được, dependency đều `DONE` | hoàn thành nốt | `/implement T-NNN` ở Bước 6, vào từ bước đang dở |
| không commit, `status --porcelain` sạch kể cả untracked, chỉ có mỗi dòng BACKLOG | chưa từng bắt đầu | `PENDING` + một dòng Notes |
| vướng dependency, thiếu credential/nội dung, chạm quyết định chưa chốt | bị chặn | `BLOCKED` + lý do + **điều kiện gỡ** |

`RUNNING` xử lý y hệt `IN_PROGRESS`. Working tree sạch **không** kết luận được "chưa bắt đầu" khi
`git worktree list` còn hơn một dòng. Bằng chứng thắng tuyên bố trong Notes.

## Bước 3 — Quét rác giữa chừng (read-only)

| Rác | Phát hiện | Đo cái gì |
|---|---|---|
| Worktree bỏ lửng | `git worktree list --porcelain` + `git -C <wt> rev-list --count main..HEAD` + `status --porcelain` | số commit CHƯA merge |
| Golden case thiếu file | duyệt thư mục golden, thiếu `input.json`/`expected.json`/`meta.json` | `/verify` check 4 sẽ FAIL |
| File nguồn viết dở | lệnh `build`/`typecheck` + `git ls-files --others --exclude-standard` | file mới của TDD không nằm trong `git diff` |
| Migration chưa áp dụng / lệch | file migration mới chưa commit, hoặc DB local khác schema | task sau chạy trên schema sai |

Lệnh đầy đủ và lý do: [references/rac-giua-chung.md](references/rac-giua-chung.md).

## Bước 4 — In tóm tắt trước, hành động sau

```
=== Tarot Platform — trạng thái phiên ===
Phase:        4 IMPLEMENT (specs đủ, DESIGN có, BACKLOG 74 task)
Commit cuối:  a1b2c3d  T-041 draw: CSPRNG engine — Implements: FR-DRAW-003
Backlog:      DONE 18 · IN_PROGRESS 1 (T-042) · BLOCKED 2 (T-061, T-066) · PENDING 53
Build:        OK · typecheck OK
Test:         214 pass / 2 fail — golden interpretation/celtic-cross-vi
Rác:          1 worktree .wt/E5-T047 còn 2 commit chưa merge · 1 migration chưa commit
Đề xuất:      merge worktree E5-T047 → sửa 2 golden đỏ → hoàn thành nốt T-042
===
```

Check không chạy được ghi `SKIPPED` kèm lý do, không ghi OK. Test đang đỏ thì việc tiếp theo là làm nó
xanh, không phải bắt task mới.

## Bước 5 — Đóng sổ và dọn rác (bước ghi duy nhất)

Bỏ qua khi `--status-only`.

1. **BACKLOG** — sửa **đúng ô `Status`** của từng task đã phân loại. Không đổi cột, không xoá dòng,
   không sắp lại thứ tự.
2. **Task file** — `BLOCKED`/`PENDING` kèm một dòng `## Notes`: lý do **và** điều kiện gỡ.
3. **Worktree** — còn commit chưa merge thì merge trước, xoá sau. Sạch cả hai phép đo thì
   `git worktree remove <path>`. Không `prune`.
4. **Golden case thiếu file** — gắn về task chủ; `expected.json` viết từ FR, không chạy code đang dở
   để sinh ra.
5. **File nguồn dở, migration dở** — gắn về task chủ, để `/implement` xử lý. Không sửa tay ở đây.

Chốt bằng một lệnh — output phải rỗng:

```bash
grep -nE '^\s*\|\s*T-[0-9]+[^|]*\|\s*(IN[_ -]?PROGRESS|RUNNING)\b' tasks/BACKLOG.md
```

## Bước 6 — Chọn điểm tiếp tục

| Trạng thái | Điểm tiếp tục |
|---|---|
| `pipeline-status.md` có pha chưa DONE | `/pipeline --resume` (chạy LẠI pha `FAILED`, không nhảy qua) |
| worktree còn commit chưa merge | merge + đánh giá trước, rồi mới xét task mới |
| task phân loại "hoàn thành nốt" | `/implement T-NNN` |
| BACKLOG sạch, còn PENDING | `/implement next` theo dependency epic |
| Phase 0–3 | khuyến nghị theo bảng Bước 1 |
| chỉ còn BLOCKED | báo từng blocker + điều kiện gỡ + ai gỡ. Không tự gỡ bằng cách hạ acceptance |

## Không làm lại việc đã xong

`/specify` và `/plan` ghi đè `specs/`: bản sinh lại có FR-ID lệch, mọi `Implements:` trong code thành
orphan và `/verify` check 6 FAIL hàng loạt. Re-implement task `DONE` là thay code đã qua verify +
review bằng code chưa qua. Nghi một task `DONE` sai thì chạy `/verify`/`/review` rồi mở task mới.

## Anti-Patterns

- **Tin dòng `IN_PROGRESS` như tin một process đang chạy.**
- **Sửa `IN_PROGRESS` thành `DONE` để `gate-stop` thôi chặn.** Hook im, BACKLOG nói dối phiên sau.
- **`git worktree prune` ngay khi thấy worktree lạ.** Có thể mất phần implement của cả một epic.
- **Sinh `expected.json` bằng code đang viết dở.** Fixture đó đóng băng luôn cả bug.
- **Coi golden test đỏ là "rác từ phiên trước".** Đỏ ở case cũ thường nghĩa là prompt hoặc deck
  content đã đổi thật — điều tra, không dọn cho khuất mắt.
- **Chạy lại `/specify` "cho chắc" sau khi mất context.** Hành động phá hoại lớn nhất một phiên resume
  có thể làm.
