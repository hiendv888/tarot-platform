---
name: pipeline
description: "Chạy tự động Phase 4→7 trên backlog Tarot Platform: IMPLEMENT mọi task PENDING → VERIFY → REVIEW → COMMIT fix → REPORT, có cổng chất lượng giữa các pha. Cổng fail thì nhảy tới REPORT chứ không dừng lặng lẽ. Dùng khi user nói 'chạy pipeline', 'build hết backlog', 'resume pipeline', hoặc ngay sau khi /tasks sinh xong tasks/BACKLOG.md."
user-invocable: true
disable-model-invocation: false
argument-hint: "[--from=verify|review|commit|report] [--only=T-NNN,...] [--epic=E4] [--resume] [--lite] [--worktree] [--interactive]"
allowed-tools: Read, Grep, Glob, Bash, Edit, Write, Skill, Workflow, TodoWrite
---

# Pipeline: chạy tự động Phase 4→7

<HARD-GATE>
Giá trị duy nhất của pipeline là verdict của nó đáng tin. Một lần bỏ cổng im lặng phá huỷ điều đó.

1. KHÔNG BAO GIỜ bỏ qua một cổng trong im lặng. Cổng fail ⇒ **nhảy tới Phase 7 REPORT**.
2. KHÔNG BAO GIỜ tuyên pipeline `done` khi `tasks/BACKLOG.md` còn dòng `IN_PROGRESS`.
3. KHÔNG BAO GIỜ hạ ngưỡng cổng để cho pass — coverage, boundary scan, golden test, severity.
4. KHÔNG BAO GIỜ bỏ qua `NEEDS_CONTEXT`/`BLOCKED` của subagent, và không coi ô `Status: DONE` trong
   backlog là bằng chứng đủ. Xử lý theo ma trận bên dưới.
5. LUÔN ghi `pipeline-status.md` sau mỗi pha, **kể cả khi pha đó fail**.
6. LUÔN sinh báo cáo ở Phase 7, kể cả khi các pha trước fail.
</HARD-GATE>

Tiền đề: `specs/FUNCTIONAL.md`, `specs/DESIGN.md`, `tasks/BACKLOG.md` (Phase 1–3 xong) và repo là
git repo. Kết quả: code + verdict verify + review + `tasks/reports/QUALITY-REPORT-<date>.md`.

## Sơ đồ

```
Phase 4  IMPLEMENT   mọi task PENDING trong scope, TDD, commit từng task
   │ GATE 4→5: ≥ 80% DONE · 0 P0 BLOCKED · task READ có golden ─── fail ─┐
Phase 5  VERIFY      /verify --full, 7 check                              │
   │ GATE 5→6: verdict ≠ FAIL · boundary scan 0 hit ─────────── fail ─────┤
Phase 6  REVIEW      /review --full, 6 trục                               │
   │ GATE 6→6b: 0 CRITICAL ──────────────────────────────────── fail ─────┤
Phase 6b COMMIT      commit fix của Phase 5/6 (cổng luôn pass)            │
Phase 7  REPORT      luôn chạy ◄──────────────────────────────────────────┘
```

Ngưỡng, loop auto-fix, schema file trạng thái: [references/gates-and-status.md](references/gates-and-status.md).

## Argument

| Cờ | Nghĩa |
|---|---|
| (rỗng) | full 4→7 trên mọi task `PENDING` |
| `--from=verify\|review\|commit\|report` | bỏ các pha trước, bắt đầu từ pha nêu tên |
| `--only=T-012,T-015` | Phase 4 chỉ chạy đúng các ID này |
| `--epic=E4` | scope = mọi task `PENDING` của epic |
| `--resume` | đọc `pipeline-status.md`, tiếp từ pha sau pha `DONE` cuối |
| `--lite` | `/verify --full` rồi nhảy Phase 7; bỏ review và commit |
| `--worktree` | tạo git worktree + branch riêng rồi chạy trong đó |
| `--interactive` | dừng ở mỗi cổng chờ user xác nhận |

Quy tắc parse:

1. Xung đột cờ, ghi warning vào `pipeline-status.md`: `--from=` thắng `--resume`; `--only=` thắng
   `--epic=`; `--resume` mà không có file trạng thái ⇒ full 4→7.
2. `--only=`/`--epic=` chỉ thu hẹp **Phase 4**. Phase 5–6 luôn chạy toàn dự án: build, coverage,
   traceability là đồ thị toàn cục — task E6 đổi schema reading chỉ lộ khi verify cả E7.
3. `--lite` là vòng nhanh giữa ngày, KHÔNG phải cổng release: `/review` chưa chạy nên R2, R4, R9, R11
   chưa ai đọc. Verdict `--lite` không bao giờ được viết là "sẵn sàng production".
4. `--worktree`: hook đọc `$CLAUDE_PROJECT_DIR/tasks/BACKLOG.md` (checkout chính). Mọi thao tác trạng
   thái task phải nhắm đường dẫn tuyệt đối đó, không nhắm bản trong worktree.

## Step 0 — kiểm tra tiền đề (dừng cứng nếu thiếu)

```bash
git rev-parse --is-inside-work-tree
test -f specs/FUNCTIONAL.md && grep -cE 'FR-[A-Z]+-[0-9]{3}' specs/FUNCTIONAL.md
test -f specs/DESIGN.md
grep -E '^\|\s*(build|test|lint|typecheck)\s*\|' specs/TECHNICAL.md | grep -c 'TBD'   # phải = 0
test -f tasks/BACKLOG.md && grep -cE '^\s*\|\s*T-[0-9]+' tasks/BACKLOG.md
```

Thiếu specs ⇒ `/specify`. Thiếu DESIGN hoặc lệnh `TBD` ⇒ `/plan`. Thiếu backlog ⇒ `/tasks`. Không phải
git repo ⇒ báo user. Đây là điểm dừng hợp lệ duy nhất trước Phase 4 — không tự sinh spec để có việc.
Đủ ⇒ khởi tạo `pipeline-status.md` với 5 dòng pha, vào Phase 4.

## Phase 4 — IMPLEMENT

Idempotent: task đã `DONE` thì bỏ qua. Mặc định **tuần tự**: `/implement T-NNN` theo thứ tự topological
của `Depends`. Chuyển **song song** (workflow `implement-epic`) chỉ khi scope có ≥ 4 task `PENDING`
**và** độc lập về file. Điểm hội tụ hay bị bỏ sót và cách đọc kết quả:
[references/dispatch-and-hooks.md](references/dispatch-and-hooks.md).

Write bị hook `guard-secrets-pii` chặn **không tính là một lượt retry**: file không đổi nên test đỏ y
như cũ. Sửa cách viết theo bảng "Ràng buộc code" của `/implement` rồi ghi lại.

### Vòng thực thi mỗi task

1. `IN_PROGRESS` trong BACKLOG (`/implement` tự làm).
2. Dispatch: tuần tự ⇒ `/implement T-NNN`; song song ⇒ subagent `task-implementer` qua workflow.
3. Đọc kết quả theo ma trận, đưa task về terminal, commit task đó, sang task kế.
4. Fail ⇒ retry tối đa **3 lượt mỗi task**; mỗi retry phải đổi một biến (thêm context từ `specs/`,
   thu hẹp scope, bổ sung fixture). Retry với prompt y hệt bị cấm.
5. Hết 3 lượt ⇒ `BLOCKED`, lý do vào `## Notes` của task file, sang task kế.

Đang ở `main` ⇒ tạo nhánh `pipeline/<scope>-<date>` trước commit đầu. Message một dòng chứa `T-NNN`
và `Implements: FR-...` — `--resume` và `/resume` dùng `git log --grep=` để phân biệt `DONE` thật với
`DONE` khai khống.

### Ma trận kết quả

| Tín hiệu | Hành động |
|---|---|
| `STATUS: DONE`, hoặc ô `DONE` + test xanh + có commit | sang task kế |
| ô `DONE` nhưng test đỏ hoặc không có commit | chưa xong thật ⇒ tính một lượt fail |
| `NEEDS_CONTEXT` trả lời được từ `specs/`, `CLAUDE.md` | trả lời, re-dispatch **một lần**; tính vào 3 lượt |
| `NEEDS_CONTEXT` không trả lời được | task về `PENDING`, câu hỏi vào "Cần quyết định"; chặn cả scope thì nhảy Phase 7 |
| `BLOCKED`, hoặc dependency chưa `DONE` | xác nhận lý do trong task file, đánh `BLOCKED`, sang task kế |

Ba thứ tuyệt đối không tự đoán thay cho `NEEDS_CONTEXT`: **nội dung ý nghĩa lá bài**, **contract của
cổng thanh toán** (tên field, chữ ký), và **ngưỡng/nhãn của bộ phân loại safety**. Đoán ở đây sinh ra
test xanh trên fixture do chính lượt này bịa — sản phẩm sai mà không check nào bắt được.

Hết Phase 4 ⇒ **GATE 4→5**.

## Phase 5 — VERIFY

Chạy `/verify --full` — luôn `--full`. Auto-fix tối đa 3 lượt qua hai đường tách biệt: finding thuộc
một task trong scope ⇒ `/implement T-NNN`; finding không thuộc task nào ⇒ `Edit` hẹp đúng finding,
KHÔNG chạm ô `Status`, ghi "Known issues", commit ở Phase 6b. Không lật task `DONE` về `IN_PROGRESS`.
`--lite`: xong Phase 5 nhảy Phase 7. Hết Phase 5 ⇒ **GATE 5→6**.

## Phase 6 — REVIEW

Chạy `/review --full`, auto-fix tối đa 3 lượt theo hai đường như Phase 5. Vi phạm R1–R12 luôn là
`CRITICAL`. Sửa `CRITICAL` xong phải chạy lại `/verify --full`; `FAIL` thì tính một lượt Phase 6. Trần
tổng **6 lần dispatch fix** cho Phase 5 + 6; chạm trần ⇒ GATE 6→6b FAIL.

## Phase 6b — COMMIT

Bỏ qua nếu `--lite`, `--from=report`, hoặc GATE 6→6b fail. Chỉ commit fix của Phase 5/6. Commit lỗi ⇒
ghi warning, đi tiếp Phase 7.

## Bước T — đóng backlog trước khi kết thúc lượt (bắt buộc ở mọi đường ra)

```bash
grep -nE '^\s*\|\s*T-[0-9]+[^|]*\|\s*(IN_PROGRESS|RUNNING)' "${CLAUDE_PROJECT_DIR:-$PWD}/tasks/BACKLOG.md"
```

Mỗi dòng còn lại về terminal theo sự thật: code xong + test xanh + `/verify` pass + có commit ⇒ `DONE`
· blocker thật đã ghi Notes ⇒ `BLOCKED` · chưa thực sự bắt đầu ⇒ `PENDING`. Không có commit tương ứng
thì là `PENDING`, không phải `DONE`. `gate-stop` fail-open ở lần chặn thứ hai (`stop_hook_active`) —
đó là cơ chế chống re-fire, không phải cửa thoát.

## Phase 7 — REPORT (luôn chạy)

Ghi `tasks/reports/QUALITY-REPORT-<date>.md` theo mẫu ở references. **Verdict cuối đúng một câu**: phần
đã build đã đủ để người dùng thật dùng chưa, nếu chưa thì thiếu đúng cái gì. Không viết "gần sẵn sàng".

## Chạy liên tục

Không hỏi "có tiếp không" giữa task hay giữa pha. Điểm dừng hợp lệ: Step 0 thiếu tiền đề ·
`NEEDS_CONTEXT` chặn toàn scope · Phase 7 xong · `--interactive`. Context sắp cạn ⇒ commit, ghi
`pipeline-status.md`, in checkpoint.

## Anti-Patterns

- **"Boundary scan chỉ hit một `Math.random` trong helper, hạ xuống WARN."** Helper đó được gọi từ
  đâu? Rút bài dự đoán được là R1 — bug production, không phải style.
- **Fan out song song hai task cùng chạm schema reading hoặc ledger.** Hai migration cùng số, merge
  "sạch", test mỗi nhánh vẫn xanh, DB production lệch.
- **Đánh `DONE` task diễn giải khi `expected.json` sinh từ output của prompt vừa viết.**
- **Chạy `--lite` trước release rồi báo "pipeline PASS".**
- **Đếm một write bị hook chặn là một lượt retry.**
- **Tuyên PASS khi một task `P0` của epic nền đang `BLOCKED`.** Con số 80% không áp dụng cho đường tới hạn.
