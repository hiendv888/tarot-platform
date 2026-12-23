# Workflow — hướng dẫn chạy

Workflow là script orchestration đa agent, chạy bằng **Workflow tool của Claude Code**, không phải
slash command. Không gõ `/spec-to-backlog` — **yêu cầu Claude chạy nó**, Claude gọi tool và script tự
điều phối subagent. Chỉ chạy khi user yêu cầu tường minh: mỗi lượt spawn hàng chục subagent.

| | Skill (`/pipeline`, `/implement`…) | Workflow |
|---|---|---|
| Chạy bởi | session hiện tại, tuần tự | nhiều subagent song song, chạy nền |
| Thấy gì | từng bước trong hội thoại | tiến trình qua `/workflows`, kết quả khi xong |
| Dùng khi | cần theo dõi và can thiệp | việc lớn, các phần độc lập |
| Chi phí | thấp | cao |

## `spec-to-backlog` — nguồn yêu cầu → specs/ → tasks/

Dựng SRS + DESIGN + backlog một nhát. Chạy **một lần** khi `specs/` và `tasks/` còn rỗng. Không hỏi
được chủ dự án giữa chừng: mọi chỗ tự quyết thành `[ASSUMED]`, non-negotiable giữ `[ĐỀ XUẤT]`. Đường
mặc định vẫn là `/specify` → `/plan` → `/tasks` — xem `/autopilot` để biết khi nào chọn workflow.

Preflight:

```bash
git status --short                 # sạch — commit trước, workflow GHI ĐÈ specs/ tasks/
ls docs/ specs/INPUT.md            # có nguồn yêu cầu
command -v pdftotext pandoc        # nếu nguồn là PDF/DOCX
```

Gọi: *"chạy workflow spec-to-backlog"* (tuỳ chọn args `{"root": "...", "tmp": "/tmp/tarot-spec"}`).

| Phase | Agent | Làm gì |
|---|---|---|
| Extract | 1 | trích text `docs/*` + `specs/INPUT.md` ra thư mục tạm |
| Scope | 1 | chia 4–7 nhóm module từ nguồn + module đề xuất |
| SRS | 1/nhóm, song song | FR/NFR mỗi nhóm → `specs/features/*.md` |
| Merge | 1 | 5 file spec lõi, khử trùng ID, Depth Enforcement |
| Design | 1 + 2 lens + 1 sửa + 1 cổng | `DESIGN.md` 9 section, phản biện, kiểm cổng 2→3 |
| Backlog | 1 + 1/epic song song + 1 | suy epic, task file, `BACKLOG.md` |

Cổng 2→3 fail (stack chưa chốt, `[DECISION NEEDED]`, lệnh `TBD`) ⇒ workflow **dừng trước Backlog** và
trả danh sách cần quyết. Backlog sinh trên DESIGN chưa chốt là backlog trace vào quyết định chưa tồn tại.

Sau khi xong: đọc `git diff`, trình `[ASSUMED]` + R1–R12 cho chủ dự án, rồi mới build.

## `implement-epic` — một epic, nhiều task song song

Args: `{"epic": "E4"}` hoặc `{"tasks": ["T-081", "T-082"]}`. Mỗi task: implement (subagent
`task-implementer`, worktree riêng) → verify → review (`spec-compliance-reviewer`), pipeline không
barrier. Task đụng chung file bị loại ra để chạy tuần tự bằng `/implement`.

Workflow **không** cập nhật `tasks/BACKLOG.md` và không merge worktree — controller (`/pipeline` hoặc
người gọi) làm việc đó theo `note` trong kết quả. Phiên đứt giữa chừng thì dấu vết duy nhất là git
worktree; `/resume` biết tìm ở đó.

`/pipeline` tự dispatch sang workflow này khi scope ≥ 4 task `PENDING` độc lập về file. Không cần chọn tay.
