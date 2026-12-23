# Rác giữa chừng — lệnh phát hiện đầy đủ và lý do

Tham chiếu của Bước 3 (phát hiện, read-only) và Bước 5 (dọn) trong `../SKILL.md`. Không loại rác nào
tự báo sau khi phiên chết: `guard-secrets-pii` chỉ bắn lúc Edit/Write, `gate-stop` chỉ đọc BACKLOG.

## 1. Git worktree bỏ lửng

Workflow `implement-epic` chạy mỗi subagent trong một worktree riêng. Phiên đứt giữa chừng để lại
worktree không ai dọn — và đó là **dấu vết duy nhất**, vì subagent bị cấm chạm `tasks/BACKLOG.md`.

```bash
git worktree list --porcelain
git -C <wt> rev-list --count main..HEAD     # số commit CHƯA merge
git -C <wt> log --oneline main..HEAD
git -C <wt> status --porcelain
```

Không dùng `git log --oneline -5`: nó in 5 commit gần nhất bất kể đã merge hay chưa — hoặc giữ worktree
rỗng vĩnh viễn, hoặc `remove --force` một worktree còn 12 commit vì 5 dòng đầu trông quen.

Chỉ khi `rev-list --count` = 0 **và** `status --porcelain` rỗng thì mới xoá (`git worktree remove`).
Không `prune` — prune dọn metadata, commit vẫn còn nhưng mất đường tìm lại.

## 2. Golden case thiếu file

```bash
G=<golden-dir trong TECHNICAL §Golden test>
for d in "$G"/*/*/; do for f in input.json expected.json meta.json; do
  [ -f "$d$f" ] || echo "THIẾU $f: $d"; done; done
```

Case nửa vời làm `/verify` check 4 FAIL chứ không im lặng. Đỏ ở case vừa tạo = case chưa hoàn tất; đỏ
ở case cũ = prompt hoặc deck content đã đổi — điều tra trước khi coi là rác.

Dọn: gắn về task chủ. `expected.json` viết từ FR. Không chạy pipeline đang dở để sinh expected.

## 3. File nguồn viết dở

```bash
<lệnh build>; <lệnh typecheck>
git diff --name-only HEAD
git ls-files --others --exclude-standard
```

`git ls-files --others` có mặt vì một lượt TDD bị đứt thường để lại đúng hai file MỚI chưa `git add`
(test + code). `git diff` không thấy chúng; bỏ qua lệnh này là bỏ mồ côi đúng phần việc thật.

Dọn: gắn về task chủ, để `/implement` xử lý — sửa tay ngoài `/implement` là bỏ qua vòng TDD và
traceability.

## 4. Migration chưa áp dụng hoặc lệch

```bash
git ls-files --others --exclude-standard | grep -iE 'migrat'
git diff --name-only HEAD | grep -iE 'migrat'
<lệnh migrate ở chế độ status/dry-run nếu stack hỗ trợ>
```

Migration viết dở mà DB local đã áp dụng một nửa thì mọi test integration sau đó chạy trên schema
không ai mô tả. Hai task song song cùng sinh migration số giống nhau là dạng lệch phổ biến nhất.

Dọn: gắn về task chủ; không tự áp dụng hay xoá migration trên DB dùng chung.
