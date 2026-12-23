# Tarot Platform — bộ công cụ Claude Code

Skill · workflow · hook · agent cho repo Tarot Platform. Kế thừa framework SDD của SaleFlowAI (vòng
đời 6 pha, cổng chất lượng, BACKLOG-driven control plane), bỏ phần đặc thù Android/connector và làm
**stack-agnostic**: không skill nào hard-code lệnh build/test — tất cả đọc từ `specs/TECHNICAL.md
§Lệnh chuẩn`, pattern boundary scan đọc từ `specs/BOUNDARIES.md §Boundary scan`.

## Cấu trúc

```
.claude/
├── settings.json        # wire hook + permission (deny sửa docs/)
├── skills/<name>/SKILL.md (+ templates/, references/)
├── agents/              # subagent: task-implementer, 2 reviewer
├── hooks/               # enforce non-negotiable ở tầng tool, không ở tầng tin tưởng model
└── workflows/*.wf.js    # orchestration đa agent — chỉ chạy khi user yêu cầu tường minh
```

## Skill

| Nhóm | Skill | Vai trò |
|---|---|---|
| Bootstrap | `using-tarot` | auto-load ở SessionStart, không user-invocable |
| Vòng đời | `/specify` | nguồn yêu cầu → SRS trong `specs/`, chốt R1–R12 + module code; template ở `specify/templates/` |
| | `/plan` | specs → `DESIGN.md` 9 section, chốt stack + `§Lệnh chuẩn` |
| | `/tasks` | DESIGN → `BACKLOG.md` + task file, epic E1..En |
| | `/implement` | TDD một task |
| | `/verify` | cổng 7 check, read-only, phát verdict |
| | `/review` | 6 trục, read-only với code |
| | `/bugfix` | regression test đỏ trước, sửa code không sửa test |
| Orchestration | `/autopilot` | toàn tuyến yêu cầu → code, 2 điểm dừng |
| | `/pipeline` | Phase 4→7 trên backlog, cổng giữa các pha |
| | `/resume` | dựng lại trạng thái sau compact/crash, đóng sổ task `IN_PROGRESS` |

## Hook

Hook chặn ở tầng tool nên đúng cả khi model quên rule. Tất cả **fail open**: lỗi parse, thiếu Python,
payload lạ đều exit 0.

| Hook | Sự kiện | Làm gì |
|---|---|---|
| `session-start` | SessionStart | inject bootstrap + phase SDD (0–3) + trạng thái backlog + pha pipeline cuối |
| `guard-secrets-pii` | PreToolUse Edit/Write | chặn secret literal và lệnh log mang PII/nội dung reading trong file nguồn (`.ts .tsx .js .py .java .kt .go .php .rb .cs .rs .vue .svelte`) |
| `gate-stop` | Stop | chặn kết thúc lượt khi BACKLOG còn task `IN_PROGRESS` |

Miễn trừ: thư mục `test/ tests/ __tests__/ spec/ e2e/ fixtures/ golden/ mocks/ docs/ specs/ tasks/
.claude/` và file `*.test.* *.spec.* *_test.py test_*.py`.

Hook chỉ active từ phiên Claude Code mở sau khi `settings.json` tồn tại. Tự test:

```bash
echo '{"tool_name":"Write","tool_input":{"file_path":"src/reading.ts","content":"console.log(req.body)"}}' \
  | .claude/hooks/run-hook.cmd guard-secrets-pii; echo "exit=$?"   # kỳ vọng 2
```

Hook theo domain (ví dụ chặn `Math.random` trong module rút bài) **chưa có**: thêm sau khi
`specs/BOUNDARIES.md` chốt và stack đã chọn — trước đó dùng boundary scan của `/verify`.

## Workflow

| Workflow | Dùng khi | args |
|---|---|---|
| `spec-to-backlog` | `specs/`, `tasks/` rỗng, muốn dựng SRS + DESIGN + backlog một nhát | `{}` |
| `implement-epic` | epic có ≥ 4 task độc lập về file | `{epic:"E4"}` hoặc `{tasks:[...]}` |

Chi tiết: `workflows/README.md`.

## Khác biệt so với bản SaleFlowAI

- Bỏ: `new-connector`, `parser-fixture`, `parser-bump`, `sync-contract`, `device-matrix`,
  `privacy-audit`, `release-agent`, `diagnose-agent`, `deploy`, `using-appagent`; hook
  `guard-automation-safety`, `check-fixture-coverage`; agent `connector-implementer`,
  `parser-fixture-author`, `reliability-reviewer`; workflow `connector-audit`.
- Thay: `guard-pii` → `guard-secrets-pii` (đa ngôn ngữ, thêm secret literal); golden fixture parser →
  golden test diễn giải; 12 epic cố định → epic suy từ DESIGN; STOP #2 "fixture thiết bị thật" →
  "dữ liệu/credential bên ngoài" (deck content, key LLM, sandbox thanh toán, bộ test safety).
- Thêm: `specs/INPUT.md` cho yêu cầu đưa qua hội thoại; vòng làm rõ bắt buộc trong `/specify`; agent
  `security-privacy-reviewer`.
- Frontmatter dùng `user-invocable` (chính tả của Claude Code), không phải `user-invokable`.

## Convention authoring

- Frontmatter bắt buộc: `name` (== tên thư mục), `description` (≥ 30 ký tự, quyết định khả năng discover).
- Skill có cổng phải có khối `<HARD-GATE>...</HARD-GATE>` và mục `## Anti-Patterns`. Body ≤ 250 dòng;
  nội dung dài đẩy sang `references/`.
- Anti-Patterns nêu **cái bẫy cụ thể của domain này**, không phải lời khuyên chung chung.
- Voice: senior solution architect Việt Nam — tiếng Việt có dấu, technical term giữ English.

## Ranh giới

- `docs/` là nguồn yêu cầu — read-only (deny trong `settings.json`).
- Non-negotiable sống ở `CLAUDE.md`. Muốn ngoại lệ thì ghi `specs/BOUNDARIES.md §Ngoại lệ đã duyệt`
  có lý do và người duyệt, không nới hook.
