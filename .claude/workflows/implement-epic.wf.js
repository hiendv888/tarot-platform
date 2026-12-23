export const meta = {
  name: 'implement-epic',
  description: 'Pipeline một epic Tarot Platform: mỗi task đi implement (worktree riêng) → verify → spec-compliance review, không chờ task khác',
  whenToUse: 'Khi một epic có ≥ 4 task PENDING độc lập về file (không chung migration, schema reading/ledger, policy auth, prompt cùng capability). Args: {epic:"E4"} hoặc {tasks:["T-081","T-082"]}. Task đụng chung file chạy tuần tự bằng /implement.',
  phases: [
    { title: 'Plan', detail: 'đọc backlog, chọn task đủ điều kiện, phát hiện xung đột file' },
    { title: 'Implement', detail: 'mỗi task một subagent trong worktree riêng' },
    { title: 'Verify', detail: 'cổng verify cho từng task ngay khi implement xong' },
    { title: 'Review', detail: 'spec compliance cho từng task' },
  ],
}

const ROOT = args?.root || '.'
const EPIC = args?.epic || null
const TASK_IDS = args?.tasks || null
if (!EPIC && !TASK_IDS) return { error: 'Cần args {epic:"E4"} hoặc {tasks:["T-081", ...]}' }

const PLAN = {
  type: 'object',
  required: ['tasks', 'conflicts', 'blocked'],
  properties: {
    tasks: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'file', 'title', 'frs', 'touches'],
        properties: {
          id: { type: 'string' }, file: { type: 'string' }, title: { type: 'string' },
          frs: { type: 'array', items: { type: 'string' } },
          touches: { type: 'array', items: { type: 'string' }, description: 'file/module task dự kiến chạm' },
          testPattern: { type: 'string', description: 'pattern cho lệnh test-one' },
        },
      },
    },
    conflicts: { type: 'array', items: { type: 'string' }, description: 'cặp task đụng chung file — bị loại khỏi fan out' },
    blocked: { type: 'array', items: { type: 'string' }, description: 'task có dependency chưa DONE' },
  },
}

phase('Plan')
const plan = await agent(
  `Chọn task để implement song song cho Tarot Platform trong repo ${ROOT}.\n\n` +
  `Đọc ${ROOT}/tasks/BACKLOG.md, các file ${ROOT}/tasks/T-*.md và ${ROOT}/.claude/skills/pipeline/references/dispatch-and-hooks.md ` +
  `(mục điểm hội tụ hay bị bỏ sót).\n` +
  (TASK_IDS ? `Phạm vi: đúng các task ${JSON.stringify(TASK_IDS)}.\n` : `Phạm vi: mọi task PENDING thuộc epic ${EPIC}.\n`) +
  `\nLoại ra:\n` +
  `- task có Depends chưa DONE → "blocked"\n` +
  `- task dự kiến chạm CÙNG file/module với task khác trong lô (migration, schema reading/ledger, policy auth, ` +
  `route registry, prompt + golden cùng capability) → cả cặp vào "conflicts", loại khỏi "tasks"\n` +
  `Thà bảo thủ còn hơn để hai subagent ghi đè lẫn nhau. Không sửa file nào.`,
  { label: 'plan', phase: 'Plan', schema: PLAN },
)

if (!plan?.tasks?.length) {
  log('Không có task nào đủ điều kiện chạy song song.')
  return { tasks: [], blocked: plan?.blocked || [], conflicts: plan?.conflicts || [] }
}
log(`${plan.tasks.length} task song song · ${plan.blocked.length} blocked · ${plan.conflicts.length} xung đột (chạy tuần tự bằng /implement).`)

const VERIFY = {
  type: 'object',
  required: ['verdict', 'checks'],
  properties: {
    verdict: { type: 'string', enum: ['PASS', 'WARN', 'FAIL'] },
    checks: {
      type: 'array',
      items: {
        type: 'object', required: ['name', 'result'],
        properties: { name: { type: 'string' }, result: { type: 'string', enum: ['PASS', 'WARN', 'FAIL', 'SKIPPED'] }, detail: { type: 'string' } },
      },
    },
    failures: { type: 'array', items: { type: 'string' } },
  },
}

// Task nào implement xong thì verify + review ngay, không chờ task chậm nhất.
// Worktree vì các subagent cùng ghi vào cây mã nguồn — không có worktree là giẫm chân nhau.
phase('Implement')
const results = await pipeline(
  plan.tasks,
  (t) => agent(
    `Implement task ${t.id} của Tarot Platform theo TDD.\n\n` +
    `ĐỌC ĐẦY ĐỦ: ${t.file}, các FR ${JSON.stringify(t.frs)} trong specs/FUNCTIONAL.md, section liên quan trong ` +
    `specs/DESIGN.md, specs/TECHNICAL.md §Lệnh chuẩn và §Golden test, và .claude/skills/implement/SKILL.md.\n\n` +
    `Test trước (chạy, phải FAIL đúng lý do) → code → test xanh → commit một dòng "${t.id} <mô tả> — Implements: ${t.frs.join(', ')}".\n` +
    `Không gọi LLM thật hay cổng thanh toán thật. Thiếu nội dung deck/contract thanh toán/nhãn safety thì trả ` +
    `NEEDS_CONTEXT, đừng tự chế.\nKHÔNG chạm tasks/BACKLOG.md — controller cập nhật sau khi verify.`,
    { label: `impl:${t.id}`, phase: 'Implement', agentType: 'task-implementer', isolation: 'worktree' },
  ).then((out) => ({ task: t, impl: out })).catch((e) => ({ task: t, impl: null, error: String(e) })),

  (r) => (r.impl == null || /STATUS:\s*(NEEDS_CONTEXT|BLOCKED)/.test(String(r.impl)))
    ? { ...r, verify: { verdict: 'FAIL', checks: [], failures: [r.impl == null ? 'implement không hoàn tất' : 'subagent trả NEEDS_CONTEXT/BLOCKED'] } }
    : agent(
        `Chạy cổng VERIFY cho task ${r.task.id} của Tarot Platform, read-only, KHÔNG sửa code.\n` +
        `Theo .claude/skills/verify/SKILL.md, lệnh lấy từ specs/TECHNICAL.md §Lệnh chuẩn, phạm vi là code của task:\n` +
        `1 build · 2 lint+typecheck · 3 test (lệnh test-one với pattern ${JSON.stringify(r.task.testPattern || r.task.id)}, rồi test) · ` +
        `4 golden (nếu task chạm READ) · 5 boundary scan theo specs/BOUNDARIES.md §Boundary scan + scan secret · 6 traceability FR-ID.\n` +
        `Check không chạy được ghi SKIPPED kèm lý do — KHÔNG ghi PASS. Boundary scan có hit = FAIL.\n` +
        `Code của task nằm trong worktree/nhánh mà subagent implement đã commit; kết quả implement: ${String(r.impl).slice(0, 1500)}`,
        { label: `verify:${r.task.id}`, phase: 'Verify', schema: VERIFY },
      ).then((v) => ({ ...r, verify: v })).catch(() => ({ ...r, verify: null })),

  (r) => (!r.verify || r.verify.verdict === 'FAIL')
    ? { ...r, review: null, skippedReview: 'verify FAIL hoặc không chạy được' }
    : agent(
        `Đối chiếu code vừa implement cho task ${r.task.id} với spec. FR trong phạm vi: ${JSON.stringify(r.task.frs)}.\n` +
        `Trả bảng FR-ID | IMPLEMENTED/PARTIAL/MISSING/UNTESTED | bằng chứng file:line, cộng finding cho hành vi thừa ` +
        `và vi phạm R1–R12, mỗi finding kèm kịch bản hỏng.`,
        { label: `review:${r.task.id}`, phase: 'Review', agentType: 'spec-compliance-reviewer' },
      ).then((rv) => ({ ...r, review: rv })).catch(() => ({ ...r, review: null })),
)

const done = results.filter(Boolean)
const passed = done.filter((r) => r.verify?.verdict === 'PASS')
const warned = done.filter((r) => r.verify?.verdict === 'WARN')
const failed = done.filter((r) => !r.verify || r.verify.verdict === 'FAIL')
const lost = plan.tasks.length - done.length
if (lost) log(`${lost} task mất kết quả giữa pipeline — controller coi là PENDING.`)
log(`PASS ${passed.length} · WARN ${warned.length} · FAIL ${failed.length}`)

return {
  epic: EPIC,
  passed: passed.map((r) => ({ id: r.task.id, title: r.task.title, frs: r.task.frs, review: r.review })),
  warned: warned.map((r) => ({ id: r.task.id, failures: r.verify?.failures || [], review: r.review })),
  failed: failed.map((r) => ({ id: r.task.id, failures: r.verify?.failures || [], error: r.error, impl: String(r.impl || '').slice(0, 800) })),
  blocked: plan.blocked,
  conflicts: plan.conflicts,
  note: 'Controller phải: merge nhánh worktree của task PASS/WARN, cập nhật tasks/BACKLOG.md (DONE cho task đã merge + review không có CRITICAL; PENDING cho FAIL hoặc mất kết quả; BLOCKED kèm lý do cho NEEDS_CONTEXT không giải được). Task trong conflicts chạy tuần tự bằng /implement.',
}
