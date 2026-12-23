# Cổng pipeline và schema pipeline-status.md

Chi tiết cho `.claude/skills/pipeline/SKILL.md`. Cổng ở đây là ngưỡng thật, không phải gợi ý. Sửa
ngưỡng là sửa định nghĩa "xong" — việc đó thuộc `specs/NON_FUNCTIONAL.md` và `specs/BOUNDARIES.md`,
không thuộc một lượt chạy pipeline.

## GATE 4→5 (IMPLEMENT → VERIFY)

Đo trên **scope** của lượt chạy.

| Điều kiện | Ngưỡng | Vi phạm |
|---|---|---|
| Không còn task `IN_PROGRESS` trong scope | tuyệt đối | FAIL |
| Tỉ lệ `DONE` trên scope | ≥ 80% | FAIL |
| Task `P0` bị `BLOCKED` | 0 | FAIL kể cả khi tỉ lệ ≥ 80% |
| Task chạm `READ` đã `DONE` có golden case | 100% | FAIL |
| Task `DONE` có `Implements: FR-...` trỏ FR có thật | 100% | FAIL |

80% cho phép vài task `P1` bị chặn bởi thứ ngoài tầm (credential sandbox chưa có, nội dung deck chưa
duyệt) mà vẫn verify được phần đã làm. `P0` thì không: nó nằm trên đường tới hạn.

**Fail** ⇒ ghi `FAILED` cho Phase 4, đưa mọi task về terminal, nhảy Phase 7.

## Phase 5 — auto-fix loop (tối đa 3 lượt)

```
lượt 1: /verify --full → FAIL → fix: /implement T-NNN nếu finding thuộc task trong scope;
        Edit hẹp đúng finding nếu không thuộc task nào (verify read-only)
lượt 2: /verify --full → FAIL → fix tiếp, chỉ check còn fail
lượt 3: /verify --full → FAIL → GATE 5→6 FAIL, nhảy Phase 7
```

Đường Edit trực tiếp KHÔNG chạm ô `Status`, không lật `DONE` về `IN_PROGRESS`. Ghi vào "Known issues",
commit ở Phase 6b.

Cấm tuyệt đối trong loop: sửa test cho xanh, hạ ngưỡng coverage, thêm loại trừ vào boundary scan, sửa
`expected.json` của golden case cho khớp output mới. Cả bốn biến lần chạy đỏ thành xanh mà không sửa gì.

## GATE 5→6 (VERIFY → REVIEW)

Verdict `/verify` ≠ `FAIL`. `WARN` đi tiếp được nhưng vào "Known issues" của báo cáo. Boundary scan
(check 5) có hit ⇒ FAIL tuyệt đối, không đếm số hit.

| Check | Được phép SKIPPED |
|---|---|
| 1 build · 2 lint+typecheck · 3 test+coverage | Không |
| 4 golden test | Chỉ khi `TECHNICAL.md §Golden test` ghi "Không áp dụng" |
| 5 boundary scan · 6 traceability | Không |
| 7 e2e smoke | Có, khi không dựng được môi trường e2e; ghi rõ thiếu gì |

## Phase 6 — auto-fix loop (tối đa 3 lượt)

`/review --full` → có `CRITICAL` → fix theo hai đường của Phase 5 → chạy lại `/verify --full` → review
lại. Verify trả `FAIL` thì tính một lượt Phase 6, không mở lại ngân sách Phase 5. Trần tổng **6 lần
dispatch fix** cho Phase 5 + 6; chạm trần ⇒ GATE 6→6b FAIL kèm danh sách check còn đỏ và `CRITICAL` còn lại.

## GATE 6→6b (REVIEW → COMMIT)

0 finding `CRITICAL`. Vi phạm R1–R12 luôn là `CRITICAL`, không hạ xuống `MAJOR` với lý do "nhánh hiếm".
`MAJOR` không chặn cổng nhưng phải thành task follow-up thật: dòng `PENDING` trong BACKLOG + file
`tasks/T-NNN.<slug>.md`.

## GATE 6b→7 (COMMIT)

Luôn pass. Commit lỗi ⇒ `WARNING` trong `pipeline-status.md`, đi tiếp Phase 7.

## pipeline-status.md

Đặt ở **repo root** (đã gitignore). Không đặt trong `tasks/`: nó cũng là bảng có ô `IN_PROGRESS`, để ở
root thì `gate-stop` không bao giờ đọc nhầm.

```markdown
# Pipeline status

Run: 2027-02-10 09:12 · Args: `--epic=E5` · Scope: 9 task · Mode: sequential

| Phase | Status | Thời điểm | Chi tiết | Gate |
|---|---|---|---|---|
| Phase 4: IMPLEMENT | DONE | 2027-02-10 11:40 | 8 DONE · 1 BLOCKED (T-061: chờ deck content tiếng Việt duyệt) | GATE 4→5 PASS |
| Phase 5: VERIFY | DONE | 2027-02-10 12:05 | verdict WARN — coverage READ 74% | GATE 5→6 PASS |
| Phase 6: REVIEW | FAILED | 2027-02-10 12:48 | 1 CRITICAL: retry diễn giải sinh idempotency key mới (R6) | GATE 6→6b FAIL |
| Phase 6b: COMMIT | PENDING | — | không chạy: cổng 6 fail | — |
| Phase 7: REPORT | DONE | 2027-02-10 12:55 | tasks/reports/QUALITY-REPORT-2027-02-10.md | — |

## Known issues
- WARN coverage READ 74% (<80%) — T-070 đã tạo.

## Cần quyết định
- T-061: nội dung ý nghĩa 78 lá chưa được chủ dự án duyệt.
```

`Status` ∈ `PENDING | IN_PROGRESS | DONE | FAILED`. Luôn đủ 5 dòng, kể cả pha không chạy. Ghi lại sau
**mỗi** pha — đây là thứ duy nhất `--resume` đọc được sau compact hoặc crash.

## Quy tắc --resume

1. Không có file ⇒ chạy full 4→7.
2. Có file ⇒ tìm pha `DONE` cuối, tiếp từ pha kế.
3. Pha cuối `FAILED` ⇒ chạy lại chính pha đó, không nhảy qua.
4. Pha cuối `IN_PROGRESS` ⇒ lượt trước chết giữa chừng; task `IN_PROGRESS` không có commit tương ứng
   trả về `PENDING` rồi chạy lại pha đó.
5. `--resume` không nhớ `--only`/`--epic`; truyền lại nếu muốn giữ scope.

## Mẫu tasks/reports/QUALITY-REPORT-<date>.md

```markdown
# Quality report — <date>

Scope: <args> · <N> task · Mode: <sequential|parallel> · Verdict: <PASS|PASS WITH WARNINGS|FAIL>

## 1. Task
<N> DONE · <M> BLOCKED · <K> PENDING. Bảng BLOCKED: ID · lý do · cần gì để mở khoá · ai gỡ.

## 2. Verify (7 check)
Bảng: check · verdict (PASS/WARN/FAIL/SKIPPED) · chi tiết. SKIPPED phải kèm lý do.

## 3. Review
CRITICAL <n> · MAJOR <n> · MINOR <n>. Mỗi finding: file:line · defect · kịch bản hỏng.

## 4. Golden test
| Capability | Prompt version | Case | Pass |

## 5. Non-negotiable
R1–R12: rule nào được kiểm bằng check nào (hook, scan, test, review); rule nào lượt này không kiểm được.

## 6. Verdict
Một câu: phần đã build đủ cho người dùng thật chưa, và nếu chưa thì thiếu đúng cái gì.
```
