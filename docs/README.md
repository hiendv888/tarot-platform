# docs/ — nguồn yêu cầu

Thư mục này chứa tài liệu yêu cầu do chủ dự án cung cấp: PDF, DOCX, Markdown, ảnh wireframe,
bảng tính. Đây là **input**, không phải artifact — Claude không được sửa (đã deny `Edit`/`Write`
trên `docs/**` trong `.claude/settings.json`).

Quy ước đặt tên để `/specify` biết bản nào mới hơn:

```
docs/<chủ-đề>_v<N>.<ext>        ví dụ: docs/yeu-cau-tarot_v1.pdf, docs/yeu-cau-tarot_v2.pdf
```

Hai bản mâu thuẫn nhau thì bản có `v` lớn hơn thắng. `/specify` ghi lại từng chỗ mâu thuẫn đã gỡ
vào cuối `specs/FUNCTIONAL.md`.

Yêu cầu đưa qua hội thoại (không có file) được ghi nguyên văn vào `specs/INPUT.md`, kèm ngày — xem
`.claude/skills/specify/SKILL.md`.
