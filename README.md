# Tarot Platform

Website tarot: đặt câu hỏi → chọn trải bài → rút bài → diễn giải → lưu lịch sử.

**Trạng thái:** framework Spec-Driven Development đã dựng sẵn; đã có tài liệu yêu cầu đầu tiên trong `docs/`,
chưa chạy `/specify`, chưa có code.

## Bắt đầu

1. Đặt tài liệu yêu cầu vào `docs/` (PDF, DOCX, Markdown) — hoặc gửi yêu cầu trong hội thoại với Claude.
2. Chạy `/specify` — Claude hỏi làm rõ, chốt non-negotiable, sinh SRS trong `specs/`.
3. `/plan` → `specs/DESIGN.md`, chốt stack. `/tasks` → `tasks/BACKLOG.md`.
4. `/pipeline` (hoặc `/implement` từng task) → code + verify + review + báo cáo.

`/autopilot` chạy cả tuyến với hai điểm dừng cho người quyết. Phiên bị đứt thì `/resume`.

## Cấu trúc

```
docs/      nguồn yêu cầu (read-only với Claude)
specs/     SRS + DESIGN — nguồn chân lý cho code
tasks/     BACKLOG.md, task file T-NNN, báo cáo chất lượng
.claude/   skills, hooks, agents, workflows — xem .claude/README.md
CLAUDE.md  định hướng cho Claude: nguyên tắc, convention, vòng đời
```
