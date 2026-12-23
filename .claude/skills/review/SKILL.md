---
name: review
description: "Phase 6 — review code Tarot Platform theo 6 trục, read-only: spec compliance, non-negotiable R1–R12, toàn vẹn reading + an toàn AI (draw, grounding, safety, prompt injection), thanh toán + nhất quán dữ liệu, bảo mật + privacy, chất lượng code + web. Sinh report CRITICAL/MAJOR/MINOR có file:line và kịch bản hỏng. Dùng khi user nói 'review code', 'review trước release', hoặc sau /verify."
user-invocable: true
disable-model-invocation: false
argument-hint: "[T-NNN | --module=READ | --full]"
allowed-tools: Read, Grep, Glob, Bash, Write, Agent
---

# Phase 6: REVIEW

Read-only với code — chỉ ghi đúng một file `tasks/reports/REVIEW-<scope>-<date>.md`. Với `--full` có thể giao trục 1 cho
subagent `spec-compliance-reviewer` và trục 5 cho `security-privacy-reviewer` (`.claude/agents/`),
chạy song song; tự làm các trục còn lại và hợp nhất.

## 6 trục review

### 1. Spec compliance
Mỗi FR trong scope: code có đúng câu EARS không, Given/When/Then có test phủ **đúng kịch bản** không,
có hành vi code làm mà spec không nói (scope creep) không.

### 2. Non-negotiable R1–R12
Đi từng rule, không chỉ những rule hook/scan bắt được. Rule mà máy không bắt được thì soi kỹ nhất:

- **R1** — có đường nào lá bài đến từ request, từ LLM, hay được rút lại khi user bấm thử lại? Reading
  đã `DRAWN` có bị update lá ở đâu không?
- **R2** — prompt có grounding bằng deck content có version không, hay để model tự nhớ ý nghĩa lá?
  Output có được kiểm rằng mọi lá nhắc tới đều thuộc reading không?
- **R4** — safety pre-check chạy **trước** LLM và trước khi trừ credit? Bị chặn thì có gọi LLM không?
- **R7** — LLM timeout giữa stream thì user thấy gì, DB ghi gì, credit thế nào?
- **R9** — mọi truy vấn reading/lịch sử/payment đi qua policy owner chung? Có endpoint nào nhận
  `userId` từ client?
- **R11** — câu hỏi có bao giờ được nối vào phần instruction của prompt không?
- **R12** — đổi prompt version, cộng/trừ credit tay, đổi quyền admin có audit log kèm actor không?

### 3. Toàn vẹn reading và an toàn AI
- Draw: CSPRNG, không lặp lá trong một spread, chiều xuôi/ngược đúng config, không thể dò kết quả trước.
- Prompt: có version, reading lưu `prompt_version` + `model`; đổi prompt có golden case mới.
- Safety: bộ phân loại khủng hoảng có test với câu tiếng Việt không dấu, viết tắt, teencode không?
  Post-check có bắt khẳng định y tế/pháp lý/tài chính (R3) không?
- Chi phí: có trần token/chi phí, có rate limit theo user, có chặn vòng retry vô hạn với LLM không?

### 4. Thanh toán và nhất quán dữ liệu
Webhook verify chữ ký trước khi parse; dedup theo id giao dịch; đến sai thứ tự; trừ credit và tạo
reading có chung transaction/idempotency key không; race giữa hai tab cùng tiêu credit cuối; hoàn
credit khi `FAILED` có chạy đúng một lần không. Tiền dùng kiểu số nguyên/decimal, không float.

### 5. Bảo mật và privacy
PII/nội dung reading trong log, error tracker, analytics event, URL query string. Share link có đủ
entropy, có thu hồi được không. Xoá lịch sử có xoá thật (cả cache, search index, share link) không.
OWASP: injection (SQL, prompt), XSS khi render diễn giải (markdown từ LLM là input không tin cậy),
CSRF, SSRF, session fixation, rate limit đăng nhập. Secret trong code/config/client bundle.

### 6. Chất lượng code và web
Ranh giới module theo DESIGN §1 (module nào gọi LLM/ghi ledger/rút bài); tên khớp DESIGN; exception
có ý nghĩa; không code chết; trang public đúng chiến lược render (SEO); a11y luồng reading; i18n
không hard-code chuỗi hiển thị trong logic.

## Phân loại finding

| Mức | Nghĩa |
|---|---|
| **CRITICAL** | vi phạm R1–R12; lộ reading/PII của user khác; trừ tiền sai hoặc hai lần; sinh nội dung cho câu hỏi khủng hoảng; secret lộ |
| **MAJOR** | sai spec; thiếu nhánh lỗi; thiếu timeout/rate limit; golden thiếu case cho prompt đã đổi; XSS cần điều kiện |
| **MINOR** | naming, duplicate nhỏ, thiếu comment ở chỗ khó, test đặt sai chỗ |

Mỗi finding: `file:line` thật · defect một câu · **kịch bản hỏng cụ thể** (input/tình huống → hậu
quả) · đề xuất sửa. Finding không nêu được kịch bản hỏng thì chưa phải finding — bỏ.

## Anti-Patterns

- **Review kiểu checklist.** "R9: OK" vô giá trị. Ghi đã đọc đường code nào và vì sao nó thoả.
- **Đẩy mọi thứ lên CRITICAL.** CRITICAL dành cho thứ làm lộ dữ liệu, sai tiền, hoặc gây hại cho
  người dùng đang khủng hoảng.
- **Review code mà không đọc spec.** Không có FR thì chỉ biết code đẹp hay xấu, không biết đúng hay sai.
- **Tin diễn giải mẫu trong golden fixture là "an toàn".** Fixture chỉ phủ case có trong đó; soi cả
  đường code xử lý case không có fixture.
- **Sửa code trong lúc review.** Read-only; fix đi qua `/implement` hoặc `/bugfix`.
