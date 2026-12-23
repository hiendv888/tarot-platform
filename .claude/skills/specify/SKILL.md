---
name: specify
description: "Phase 1 — biến yêu cầu của chủ dự án (docs/* hoặc yêu cầu gửi trong hội thoại) thành SRS có cấu trúc trong specs/: OVERVIEW, FUNCTIONAL (EARS + Given/When/Then), NON_FUNCTIONAL, TECHNICAL, BOUNDARIES; chốt non-negotiable R1–R12 và module code đang ở trạng thái [ĐỀ XUẤT]. Dùng khi user đưa yêu cầu tarot platform, nói 'viết spec', 'specify', 'bắt đầu từ yêu cầu', hoặc khi specs/ còn rỗng."
user-invocable: true
disable-model-invocation: true
argument-hint: "[--module=DRAW|READ|PAY|...] [--revise]"
allowed-tools: Read, Grep, Glob, Bash, Edit, Write, AskUserQuestion
---

# Phase 1: SPECIFY

<HARD-GATE>
KHÔNG được gọi `/plan`, scaffold project, cài dependency hay viết bất kỳ dòng code sản phẩm nào cho
đến khi TẤT CẢ điều kiện sau đúng:
1. 5 file spec lõi tồn tại VÀ đã populate (không còn placeholder `<...>` của template)
2. Mọi FR dùng một trong 5 EARS pattern + có acceptance criteria Given/When/Then
3. Depth Enforcement Pass đã chạy và ghi kết quả
4. Không còn `[NEEDS CLARIFICATION]`
5. Non-negotiable và module code đã được chủ dự án xác nhận; `CLAUDE.md` không còn nhãn `[ĐỀ XUẤT]`
   ở hai mục đó
Áp dụng cả khi yêu cầu "đơn giản". Spec skeleton là nguyên nhân rework số 1.
</HARD-GATE>

## Bước 0 — Thu nhận nguồn

Hai loại nguồn, đọc cả hai nếu có:

| Nguồn | Cách đọc |
|---|---|
| `docs/*.pdf` | `pdftotext -layout "$f" "$TMP/$(basename "${f%.*}").txt"`; không có `pdftotext` thì Read với `pages` |
| `docs/*.docx` | `pandoc -t gfm "$f" -o "$TMP/....md"` |
| `docs/*.md`, ảnh, bảng tính | Read trực tiếp |
| Yêu cầu gửi trong hội thoại | **ghi nguyên văn** vào `specs/INPUT.md` trước, rồi mới phân tích |

`$TMP` là scratchpad của phiên, không phải `docs/` (read-only).

`specs/INPUT.md` là append-only: mỗi lần nhận yêu cầu thêm một mục `## <YYYY-MM-DD> — <tóm tắt 1 dòng>`
và dán nguyên văn bên dưới. Không diễn giải, không sửa chính tả, không gộp với mục cũ — đây là bằng
chứng cho câu "nguồn: INPUT 2026-12-23" trong FR. Mục sau mâu thuẫn mục trước thì mục sau thắng.

## Bước 1 — Vòng làm rõ (bắt buộc khi nguồn mỏng)

Nguồn dưới ~2 trang thường thiếu đúng những thứ quyết định kiến trúc. Trước khi viết FR, đối chiếu
nguồn với danh sách dưới; câu nào nguồn chưa trả lời thì hỏi chủ dự án (AskUserQuestion, gom tối đa
4 câu một lượt, mỗi câu có phương án đề xuất):

1. **Diễn giải bởi ai** — chỉ AI, chỉ reader thật (marketplace), hay cả hai? Quyết định có module `RDR`.
2. **Kiếm tiền** — miễn phí có giới hạn, credit theo lượt, subscription, hay trả theo reading với
   reader? Cổng thanh toán nào (VNPay, MoMo, Stripe…)? Quyết định độ sâu module `PAY`.
3. **Thị trường và ngôn ngữ** — chỉ Việt Nam/tiếng Việt hay đa ngôn ngữ? Ảnh hưởng deck content,
   SEO, cổng thanh toán, luật dữ liệu cá nhân (Nghị định 13/2023).
4. **Nội dung deck** — bộ bài nào (Rider–Waite…), ý nghĩa 78 lá lấy từ đâu, ai duyệt nội dung, bản
   quyền hình ảnh lá bài.
5. **Tài khoản** — bắt buộc đăng nhập để rút bài hay cho khách vãng lai? Đăng nhập bằng gì?
6. **Nền tảng** — chỉ web, hay web + PWA/mobile app? SEO có phải kênh tăng trưởng chính?
7. **Stack và hạ tầng** — có ràng buộc sẵn (đội quen stack nào, server có sẵn) hay để `/plan` đề xuất?
8. **Non-negotiable** — xác nhận/sửa/bỏ từng rule R1–R12 trong `CLAUDE.md`.

Chủ dự án chưa trả lời được một câu → ghi `[ASSUMED]` kèm giả định và lý do, liệt kê ở
`specs/OVERVIEW.md §Giả định chờ xác nhận`. Tự quyết là được; tự quyết im lặng thì không.

## Sản phẩm

Template ở `templates/` cùng thư mục skill này — copy rồi điền, không tự chế cấu trúc khác.

| File | Nội dung |
|---|---|
| `specs/OVERVIEW.md` | vấn đề, sản phẩm, scope IN/OUT, actor, module map, glossary (spread, reading, deck content, credit…), context diagram, giả định chờ xác nhận |
| `specs/FUNCTIONAL.md` | `FR-{MODULE}-{NNN}` theo EARS + Given/When/Then, nhóm theo module; cuối file: mâu thuẫn nguồn đã gỡ + kết quả Depth Enforcement |
| `specs/NON_FUNCTIONAL.md` | `NFR-{TYPE}-{NNN}` có metric + cách đo |
| `specs/TECHNICAL.md` | stack (hoặc `[DECISION NEEDED]`), **§Lệnh chuẩn**, §Golden test, môi trường, tích hợp bên ngoài |
| `specs/BOUNDARIES.md` | R1–R12 thành NEVER/ALWAYS/ASK, **§Boundary scan**, scope OUT kỹ thuật |
| `specs/features/{module}.md` | cho module phức tạp: thường là `READ`, `PAY`, `DRAW` |

`§Lệnh chuẩn` và `§Boundary scan` là hai bảng mà `/verify`, `/pipeline`, `/resume` đọc trực tiếp.
Stack chưa chốt thì để ô lệnh là `TBD — chốt ở /plan`, không bịa lệnh.

## Bản đồ module → FR prefix

Danh sách đề xuất ở `CLAUDE.md §Module code`. Chốt với chủ dự án rồi ghi vào `specs/OVERVIEW.md
§Module`, bỏ module không trong scope (thường là `RDR` nếu chỉ có AI). Sau đó cập nhật `CLAUDE.md`.

## Quy tắc viết FR

- 1 trong 5 EARS pattern (Ubiquitous, Event-driven, State-driven, Optional, Unwanted). `SHALL` chỉ ở
  mệnh đề hệ quả.
- Given/When/Then tách riêng khỏi câu EARS. Atomic: một FR = một hành vi kiểm thử được.
- Priority: `Must` | `Should` | `Could` | `Won't`. Nguồn: `docs/<file> §N` hoặc `INPUT <ngày>`.
- Điểm chưa rõ → `[NEEDS CLARIFICATION]` + 2–3 phương án, giải quyết trước cổng.

Ví dụ đúng cho domain này:

> **FR-DRAW-004** — *Event-driven.* WHEN người dùng xác nhận spread và câu hỏi, the system SHALL rút
> đúng số lá của spread bằng CSPRNG phía server, gán chiều xuôi/ngược theo cấu hình spread, và persist
> reading ở trạng thái `DRAWN` trước khi gọi bất kỳ bước diễn giải nào.
> *Given* spread `three-card` trên deck 78 lá, *When* client gọi tạo reading kèm trường `cards` tự
> chọn, *Then* response chứa 3 lá đôi một khác nhau do server rút, trường `cards` của client bị bỏ
> qua, và bản ghi reading tồn tại với `status=DRAWN` trước khi có request nào tới LLM.
> Priority: Must. Nguồn: INPUT 2026-12-23. Liên quan: R1, R7.

## NFR bắt buộc có metric

Không chấp nhận "phải nhanh", "phải an toàn". Ví dụ mức đo (con số thật chốt với chủ dự án):

- `NFR-PERF-*` — LCP trang public < 2.5s p75 mobile 4G; token đầu tiên của reading < 3s; reading
  hoàn chỉnh < 20s p95; API không-LLM < 300ms p95.
- `NFR-REL-*` — webhook thanh toán trùng xử lý đúng 1 lần (100%); reading `FAILED` không trừ credit
  (100%); uptime ≥ 99.5%/tháng.
- `NFR-SEC-*` / `NFR-PRIV-*` — TLS-only; xoá lịch sử hiệu lực ≤ 24h kể cả backup policy; 0 PII trong
  log (đo bằng scan log); retention reading của tài khoản đã xoá.
- `NFR-COST-*` — chi phí LLM trung bình mỗi reading ≤ X; trần chi phí/ngày + hành vi khi chạm trần.
- `NFR-A11Y-*` — WCAG 2.1 AA cho luồng reading. `NFR-SEO-*` — trang ý nghĩa lá bài indexable, SSR/SSG.
- `NFR-SAFE-*` — tỉ lệ phát hiện chủ đề khủng hoảng trên bộ test chuẩn; 0 reading sinh ra cho câu hỏi
  thuộc bộ test đó.

## Depth Enforcement Pass (bắt buộc — chống spec skeleton)

Sau khi sinh xong, tự review đối kháng, ghi kết quả vào cuối `FUNCTIONAL.md`:

1. **Đếm.** Mỗi module trong scope ≥ 3 FR. Module có tiền hoặc LLM (`PAY`, `READ`) ít FR hơn module
   giao diện là dấu hiệu thiếu.
2. **Truy nguồn.** Mỗi FR chỉ tới một đoạn cụ thể trong `docs/` hoặc `INPUT`. Không truy được =
   FR bịa → xoá hoặc đánh `[ASSUMED]`.
3. **Phủ ngược.** Duyệt từng đoạn nguồn: đoạn nào không map vào FR nào thì bổ sung FR hoặc ghi vào
   scope OUT có lý do.
4. **Failure path.** Mỗi FR happy path có FR cho nhánh lỗi liên quan: LLM timeout/lỗi, webhook trùng
   hoặc sai chữ ký, chưa đăng nhập, đọc reading của người khác, câu hỏi khủng hoảng, câu hỏi rỗng/
   lạm dụng/prompt injection, hết credit, rate limit, deck content thiếu.
5. **Đo được.** Mọi NFR có con số + cách đo.
6. **Phủ non-negotiable.** R1–R12 (bản đã chốt) mỗi rule truy ra ≥ 1 FR/NFR và ≥ 1 dòng trong
   `BOUNDARIES.md`. Rule không xuất hiện trong spec sẽ không xuất hiện trong code.

## Anti-Patterns

- **FR "hệ thống bói bài bằng AI cho người dùng".** Đó là cả một luồng. Tách: chọn spread, rút bài,
  persist, grounding deck content, sinh diễn giải, lọc an toàn, trừ credit, lưu lịch sử — mỗi bước
  fail theo cách riêng.
- **Để LLM "chọn lá cho tự nhiên" hoặc rút bài ở client cho mượt animation.** Vi phạm R1 ngay từ spec;
  sau này không ai chứng minh được kết quả không bị thao túng.
- **Bỏ nhánh chủ đề khủng hoảng vì "chỉ là giải trí".** Người hỏi về tự hại sẽ hỏi bất kể sản phẩm
  định vị thế nào. R4 phải có FR + bộ test, không chỉ một câu disclaimer.
- **Spec thanh toán chỉ có happy path.** Webhook đến hai lần, đến trước redirect, đến sau khi user
  đóng tab, sai chữ ký — bốn FR first-class, không phải "xử lý sau".
- **Tự chọn stack trong `/specify` khi nguồn không nói.** Ghi `[DECISION NEEDED]` trong TECHNICAL,
  để `/plan` đề xuất có lý do. Spec chọn stack ngầm thì DESIGN chỉ còn hợp thức hoá.
- **Sửa `specs/INPUT.md` cho khớp spec.** INPUT là bằng chứng nguồn; sửa nó là xoá dấu vết.
- **Giải quyết `[NEEDS CLARIFICATION]` bằng cách xoá nó.** Hoặc hỏi, hoặc `[ASSUMED]` kèm lý do.

## Output Checklist

- [ ] Yêu cầu qua hội thoại đã ghi nguyên văn vào `specs/INPUT.md`
- [ ] Vòng làm rõ đã chạy; câu chưa trả lời thành `[ASSUMED]` trong OVERVIEW
- [ ] 5 file lõi populated, không còn placeholder template
- [ ] Mọi FR: EARS + Given/When/Then + priority + nguồn
- [ ] Mọi NFR có metric + cách đo
- [ ] `TECHNICAL.md §Lệnh chuẩn` và `BOUNDARIES.md §Boundary scan` có mặt (ô `TBD` được phép)
- [ ] R1–R12 và module code đã chốt; `CLAUDE.md` bỏ nhãn `[ĐỀ XUẤT]` ở hai mục đó
- [ ] Depth Enforcement 6 bước đã chạy, kết quả ở cuối FUNCTIONAL.md
- [ ] Đã báo user: số FR/NFR theo module, danh sách `[ASSUMED]`, câu hỏi còn mở
