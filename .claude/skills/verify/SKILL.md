---
name: verify
description: "Phase 5 — cổng chất lượng Tarot Platform, read-only: build, lint + typecheck, test + coverage, golden test diễn giải, boundary scan theo specs/BOUNDARIES.md, traceability FR-ID, e2e smoke. Phát verdict PASS/WARN/FAIL. Dùng khi user nói 'verify', 'chạy cổng chất lượng', hoặc sau khi implement xong task."
user-invocable: true
disable-model-invocation: false
argument-hint: "[T-NNN | --module=DRAW | --full]"
allowed-tools: Read, Grep, Glob, Bash
---

# Phase 5: VERIFY

Read-only gate. Skill này **không sửa code** — nó phát verdict. Sửa là việc của `/implement`,
`/bugfix`, hoặc vòng auto-fix của `/pipeline`.

Mọi lệnh lấy từ `specs/TECHNICAL.md §Lệnh chuẩn` theo tên; pattern scan lấy từ `specs/BOUNDARIES.md
§Boundary scan`. Skill này không chứa lệnh của stack nào. Ô lệnh còn `TBD` ⇒ check đó FAIL (không
phải SKIPPED): thiếu lệnh nghĩa là không ai kiểm được, và đó là lỗi của Phase 2.

## 7 check

Chạy theo thứ tự; check không chạy được thì ghi `SKIPPED` kèm lý do — chỉ check 4 và 7 được phép
SKIPPED, và chỉ với lý do nêu ở từng check.

### 1. Build
Lệnh `build`. FAIL → dừng luôn, các check sau ghi `KHÔNG CHẠY — build FAIL`.

### 2. Lint + typecheck
Lệnh `lint` và `typecheck`. Lỗi = FAIL. Warning không chặn, ghi số lượng.

### 3. Test + coverage
Lệnh `test`, `test-integration`, rồi `coverage`. Ngưỡng ở `specs/NON_FUNCTIONAL.md §Ngưỡng cổng chất
lượng`; không có thì mặc định 80% line cho module có tiền, LLM hoặc dữ liệu user (`DRAW`, `READ`,
`PAY`, `HIST`, `AUTH`). Test đỏ = FAIL; coverage dưới ngưỡng = WARN.

### 4. Golden test diễn giải
Lệnh `golden`. Mọi case dưới thư mục golden phải pass, báo cáo theo capability:
`safety: 18/18 · interpretation: 31/32 (FAIL: three-card-reversed-vi)`. Thêm hai kiểm tra rẻ:

```bash
# case thiếu file bắt buộc
for d in <golden-dir>/*/*/; do for f in input.json expected.json meta.json; do
  [ -f "$d$f" ] || echo "THIẾU $f: $d"; done; done
# prompt file có version mà không case nào tham chiếu
```

SKIPPED chỉ khi `TECHNICAL.md §Golden test` ghi "Không áp dụng". Có module `READ` mà không có golden
case nào = FAIL (R8).

### 5. Boundary scan
Với từng dòng của `BOUNDARIES.md §Boundary scan`:

```bash
grep -rnE '<pattern>' <phạm vi> | grep -vE '<loại trừ>'
```

Bất kỳ hit nào = **FAIL**, không phải WARN. Ngoài bảng, luôn chạy thêm hai scan không phụ thuộc stack
(hook chỉ chặn lúc ghi, code có thể đã vào bằng đường khác — merge, copy tay):

```bash
grep -rnE 'sk-ant-|sk_live_|whsec_|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY' \
  --exclude-dir={node_modules,.git,dist,build,.next,.venv,.claude,specs,docs,tasks} .   # R10
git ls-files | grep -E '(^|/)\.env($|\.)' | grep -v '\.env\.example$'    # .env bị commit
```

### 6. Traceability
Mọi `Implements: FR-...` trong code/test trỏ tới FR có thật. Orphan = FAIL. FR `Must` chưa có code =
WARN (bình thường giữa Phase 4).

```bash
T="${TMPDIR:-/tmp}"
git grep -hoE 'FR-[A-Z]+-[0-9]{3}' -- ':!specs' ':!tasks' ':!docs' ':!.claude' | sort -u > "$T/code-frs.txt"
grep -ohE 'FR-[A-Z]+-[0-9]{3}' specs/FUNCTIONAL.md | sort -u > "$T/spec-frs.txt"
comm -23 "$T/code-frs.txt" "$T/spec-frs.txt"     # orphan — phải rỗng
```

### 7. E2E smoke
Lệnh `e2e` cho luồng TC01 (hỏi → rút → diễn giải bằng fake LLM → lưu) và TC05 (owner check).
SKIPPED chỉ khi môi trường chạy e2e không dựng được (ghi rõ thiếu gì).

## Verdict

| Verdict | Điều kiện |
|---|---|
| **PASS** | 1–6 pass (4 có thể SKIPPED theo đúng điều kiện), 7 pass hoặc SKIPPED có lý do |
| **WARN** | như PASS nhưng coverage dưới ngưỡng, hoặc có FR `Must` chưa implement |
| **FAIL** | bất kỳ check 1–6 fail, hoặc check 4 SKIPPED sai điều kiện |

Báo cáo: bảng 7 dòng (check · kết quả · chi tiết), verdict, và hành động cụ thể cho từng FAIL.
Không diễn giải FAIL thành "gần pass".

## Anti-Patterns

- **Ghi PASS cho check đã SKIPPED.** SKIPPED nói ta chưa biết, không nói là ổn.
- **Hạ boundary scan xuống WARN** vì "chỉ một chỗ". Một `Math.random()` trong draw engine là kết quả
  rút bài dự đoán/tái lập được; một `console.log(req.body)` là mọi câu hỏi riêng tư nằm trong log.
- **Thêm path vào cột loại trừ để scan xanh.** Đó là sửa cổng thay vì sửa code; ngoại lệ thật đi qua
  `BOUNDARIES.md §Ngoại lệ đã duyệt` có người duyệt.
- **Coi golden test xanh là diễn giải tốt.** Golden test chứng minh pipeline không hồi quy so với
  fixture; chất lượng văn bản diễn giải cần người đọc. Đừng viết verdict vượt quá cái check đo được.
- **Chạy verify rồi tự sửa code luôn.** Trộn verify với fix làm mất tín hiệu cổng.
