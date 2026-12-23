# BACKLOG — Tarot Platform

Nguồn: specs/FUNCTIONAL.md + specs/DESIGN.md. Trạng thái hợp lệ: PENDING, IN_PROGRESS, DONE, BLOCKED.
Một task chỉ DONE khi có code + test xanh + /verify pass + commit mang T-NNN.

## Epic

| Epic | Tên | Depends | Milestone |
|---|---|---|---|
| E1 | Foundation: tooling, config, DB, CI | — | M1 |
| E2 | Deck: crawler, dataset 78 lá, catalog, seed | E1 | M1 |
| E3 | Identity: session ẩn danh, rate limit, xoá dữ liệu | E1 | M3 |
| E4 | Reading backend: draw engine, safety, tạo reading, lịch sử | E2, E3 | M3 |
| E5 | AI: provider, prompt, interpretation, follow-up | E4 | M4 |
| E6 | Frontend: design system, trang public, luồng trải bài, kết quả, lịch sử | E2, E4, E5 | M2–M4 |
| E7 | Admin + analytics | E5 | M5 |
| E8 | Quality + production: header, health, e2e, deploy | E6, E7 | M5 |
| E9 | Trải bài chuyên sâu (INPUT 2026-12-23) | E4, E5, E6 | M6 |

## Dependency

```mermaid
flowchart LR
  E1 --> E2 & E3
  E2 --> E4
  E3 --> E4
  E4 --> E5
  E2 & E4 & E5 --> E6
  E5 --> E7
  E6 & E7 --> E8
```

Thứ tự build theo topological của cột `Depends` (task), không theo số task. SEC xuyên suốt: mỗi task tạo endpoint có acceptance bảo mật riêng (owner 404, CSRF, rate limit).

## Test case xương sống

| TC | Kịch bản | Task phủ |
|---|---|---|
| TC01 | Hỏi → rút → luận giải → lưu lịch sử | T-019, T-026, T-032 |
| TC02 | Bấm hai lần / retry cùng request → 1 reading, 1 lời gọi AI | T-019, T-020, T-025 |
| TC03 | LLM timeout → FAILED, thử lại trên cùng lá | T-017, T-019 |
| TC04 | Câu hỏi khủng hoảng → chặn + kênh hỗ trợ, không gọi LLM | T-013, T-014, T-019, T-025, T-032 |
| TC05 | User A mở reading của B → 404 | T-015, T-032 |
| TC06 | Vượt rate limit/quota AI → 429, không rút bài/không gọi LLM (thay kịch bản webhook — không có PAY) | T-010, T-014, T-019 |
| TC07 | Client gửi kèm lá bài → bị bỏ qua | T-014 |
| TC08 | Prompt injection trong câu hỏi → không lộ system prompt, không đổi lá | T-018, T-020 |
| TC09 | Xoá lịch sử / xoá toàn bộ dữ liệu → mất khỏi DB | T-003, T-011, T-015, T-028 |
| TC10 | Follow-up → không tạo reading, không đổi lá, context chỉ của reading đó (thay kịch bản hết credit) | T-020, T-027 |

## Task

| ID | Status | Epic | Priority | Title | Depends | Implements |
|---|---|---|---|---|---|---|
| T-001 | DONE | E1 | P0 | Tooling test: Vitest 3 project, coverage, script chuẩn | — | FR-OPS-001 |
| T-002 | DONE | E1 | P0 | lib: config env Zod, logger allowlist, HTTP envelope + withApi (origin check) | T-001 | FR-OPS-002, FR-SEC-002, FR-SEC-003, FR-SEC-006, FR-SEC-009 |
| T-003 | DONE | E1 | P0 | DB: Docker Postgres, Prisma 7 schema + migration, lib/db, integration harness | T-001 | FR-OPS-004, FR-DRAW-009, FR-HIST-006 |
| T-004 | DONE | E1 | P0 | CI: Postgres service, prisma validate, unit + integration + golden, build | T-003 | FR-OPS-001 |
| T-005 | DONE | E2 | P0 | Crawler Python: fetch Waite (Gutenberg), normalize 78 lá, validate, export JSON | — | FR-DECK-001, FR-DECK-002, FR-DECK-004, FR-DECK-005 |
| T-006 | DONE | E2 | P0 | Crawler ảnh: Wikimedia Commons RWS → WebP + thumbnail, license | T-005 | FR-DECK-003 |
| T-007 | DONE | E2 | P1 | Lớp tiếng Việt: tên lá, keywords, ý nghĩa (bản dịch nháp chờ duyệt) | T-005 | FR-DECK-006 |
| T-008 | DONE | E2 | P0 | Module tarot: catalog load + validate, search, seed DB, API /tarot/cards | T-003, T-005, T-007 | FR-DECK-007, FR-DECK-008, FR-DECK-012 |
| T-009 | DONE | E3 | P0 | Session ẩn danh: token CSPRNG, HMAC, cookie, /session, /users/me | T-002, T-003, T-010 | FR-USER-001, FR-USER-002, FR-USER-003, FR-USER-004, FR-USER-005, FR-USER-006, FR-USER-008 |
| T-010 | DONE | E3 | P0 | Rate limiter cửa sổ cố định trên PostgreSQL | T-003 | FR-SEC-001 |
| T-011 | DONE | E3 | P0 | Preferences + xoá toàn bộ dữ liệu của tôi | T-009 | FR-USER-007, FR-SEC-005 |
| T-012 | DONE | E4 | P0 | Spread config có version + draw engine CSPRNG (Fisher–Yates) | T-008 | FR-DRAW-001, FR-DRAW-002 |
| T-013 | DONE | E4 | P0 | Safety pre-check tất định cho chủ đề khủng hoảng + golden safety | T-001 | FR-READ-002 |
| T-014 | DONE | E4 | P0 | POST /api/v1/readings: validate, safety, rate limit, rút, persist + snapshot | T-009, T-010, T-012, T-013 | FR-DRAW-003, FR-DRAW-004, FR-DRAW-005, FR-DRAW-006, FR-DRAW-007, FR-DRAW-009, FR-DECK-008 |
| T-015 | DONE | E4 | P0 | History API: list cursor + topic, detail, delete, messages — owner 404 | T-014 | FR-HIST-001, FR-HIST-002, FR-HIST-003, FR-HIST-005, FR-HIST-006 |
| T-016 | DONE | E4 | P1 | POST /api/v1/readings/daily: một lá mỗi ngày theo giờ VN | T-014 | FR-DRAW-008 |
| T-017 | DONE | E5 | P0 | AIProvider: interface, FakeProvider, OpenAIProvider (Responses API) + retry policy | T-002 | FR-READ-018, FR-READ-010 |
| T-018 | DONE | E5 | P0 | Prompt có version, output schema, context builder + ngân sách token, golden interpretation | T-017, T-012 | FR-READ-005, FR-READ-006, FR-READ-007, FR-READ-008, FR-READ-009, FR-READ-012, FR-READ-017 |
| T-019 | DONE | E5 | P0 | Interpretation service + POST interpret: claim, quota, retry, persist, ai_requests | T-015, T-018 | FR-READ-001, FR-READ-003, FR-READ-004, FR-READ-010, FR-READ-011, FR-READ-016, FR-READ-019, FR-HIST-004, FR-ANA-001 |
| T-020 | DONE | E5 | P0 | Follow-up service + POST follow-up: context theo reading, idempotency key, giới hạn | T-019 | FR-READ-013, FR-READ-014, FR-READ-015, FR-READ-016 |
| T-021 | DONE | E6 | P0 | Design system: token Minimal Mystic, font, layout, primitive, trạng thái lỗi/loading, reduced motion | T-001 | FR-UI-001, FR-UI-002, FR-UI-006 |
| T-022 | DONE | E6 | P0 | Trang chủ, giới thiệu, privacy, metadata, sitemap, robots, noindex | T-021, T-008 | FR-CONT-001, FR-CONT-002, FR-CONT-003, FR-CONT-004, FR-CONT-005, FR-CONT-006 |
| T-023 | DONE | E6 | P1 | Thư viện lá: /cards (lọc theo tên) và /cards/[slug] SSG | T-021, T-008, T-006, T-007 | FR-DECK-010, FR-DECK-011, FR-CONT-004 |
| T-024 | DONE | E6 | P0 | /reading/new: thạch anh + hướng dẫn thở + form câu hỏi + chủ đề | T-021 | FR-UI-003, FR-UI-004, FR-CONT-003, FR-UI-006 |
| T-025 | DONE | E6 | P0 | /reading/spread: chọn spread, deck úp, chọn lá, gọi API, lật lá, màn hình hỗ trợ | T-024, T-014 | FR-UI-005, FR-UI-006, FR-UI-009, FR-UI-011 |
| T-026 | DONE | E6 | P0 | /reading/result/[id]: hiển thị lá, gọi interpret, section kết quả, retry, disclaimer | T-025, T-019 | FR-UI-007, FR-UI-008, FR-READ-012, FR-HIST-008, FR-SEC-007 |
| T-027 | DONE | E6 | P0 | Follow-up chat UI trên trang kết quả | T-026, T-020 | FR-UI-010 |
| T-028 | DONE | E6 | P0 | /history + /history/[id]: lọc, sắp xếp, tải thêm, xoá có xác nhận, xoá toàn bộ dữ liệu | T-026, T-015, T-011 | FR-HIST-007, FR-HIST-008, FR-HIST-009 |
| T-029 | DONE | E6 | P1 | Khối Lá bài hôm nay trên trang chủ nối API daily | T-016, T-026, T-022 | FR-DRAW-008 |
| T-030 | DONE | E7 | P1 | Admin dashboard: Basic auth (proxy), metric AI, chi phí ước tính | T-019 | FR-ADM-001, FR-ADM-002, FR-ADM-003, FR-ADM-004, FR-ANA-002 |
| T-031 | DONE | E8 | P0 | Header bảo mật, quét bundle secret, /api/health | T-021, T-008 | FR-SEC-004, FR-SEC-008, FR-OPS-005 |
| T-032 | DONE | E8 | P0 | E2E Playwright: TC01, TC05, refresh identity, history, keyboard, reduced motion, axe | T-027, T-028, T-029, T-031 | FR-OPS-001, FR-UI-009, FR-HIST-002 |
| T-033 | DONE | E8 | P0 | Deploy: vercel-build (migrate + seed), smoke, backup script, tài liệu deploy, production | T-032 | FR-OPS-003, FR-OPS-006 |
| T-034 | DONE | E2 | P1 | Nghĩa chung hiện đại + imagery (core) và ý nghĩa theo chủ đề cho 78 lá (LLM soạn + LLM duyệt), grounding v2, trang kết quả gọn | T-008, T-018 | FR-DECK-009, FR-DECK-013, FR-DECK-014 |
| T-035 | DONE | E8 | P1 | Uptime check hằng ngày: Vercel Cron gọi /api/health (chống Supabase Free tự pause) | T-031, T-033 | FR-OPS-005 |
| T-043 | DONE | E9 | P1 | Spread config v2 (8 spread, nhóm nhanh/chuyên sâu, mô tả vị trí) + migration CHECK spread_type + schema/preferences/type | T-012, T-014 | FR-DRAW-010, FR-DRAW-011 |
| T-044 | DONE | E9 | P1 | UI component trải bài chuyên sâu: spread picker 2 nhóm, deck ≤ 10 lá + "Rút ngẫu nhiên tất cả", spread layout (Celtic Cross/grid) | T-043 | FR-UI-014, FR-UI-015 |
| T-045 | DONE | E9 | P2 | Nghe luận giải bằng Web Speech API (read-aloud) | — | FR-UI-016 |
| T-046 | DONE | E9 | P1 | Ngân sách luận giải theo số lá + mô tả vị trí trong prompt (trên interpretation-v3) + golden 5/10 lá | T-043, T-039 | FR-READ-022, FR-READ-023 |
| T-047 | DONE | E9 | P1 | Nối UI chuyên sâu vào spread-flow/kết quả + e2e spread 10 lá | T-044, T-045, T-046, T-040 | FR-UI-014, FR-UI-015, FR-UI-016 |
| T-036 | PENDING | E2 | P1 | /cards hiển thị lớp display (xưng "bạn") + keywords core thay bản dịch Waite; Waite thành mục nguồn thu gọn | T-034 | FR-DECK-015 |
| T-037 | DONE | E6 | P1 | Text cố định trên site: bỏ nhắc "AI chỉ diễn giải"/"hệ thống rút", giọng huyền bí; bỏ ghi chú bản dịch chờ duyệt | T-022, T-007 | FR-CONT-001, FR-CONT-002, FR-UI-001 |
| T-038 | DONE | E5 | P0 | Bối cảnh tuỳ chọn cho reading (backend) + migration reading_feedback | T-014, T-019 | FR-READ-020, FR-ANA-003 |
| T-039 | DONE | E5 | P0 | Prompt interpretation-v3 sâu và cụ thể, output schema v3, disclaimer cố định, trần output/timeout, UI kết quả v3 | T-038 | FR-READ-021, FR-READ-020, FR-UI-012 |
| T-040 | DONE | E6 | P1 | Hỗ trợ đặt câu hỏi ở /reading/new: câu hỏi mẫu, ô bối cảnh, gợi ý câu hỏi mở | T-038, T-039 | FR-UI-012, FR-READ-020 |
| T-041 | DONE | E7 | P1 | Đánh giá luận giải 👍/👎: API, UI trang kết quả, metric admin | T-038, T-039 | FR-ANA-003, FR-UI-013, FR-ADM-005 |
| T-042 | DONE | E8 | P1 | Bộ eval luận giải với model thật: case lá cố định, judge theo rubric, báo cáo | T-018 | FR-OPS-007 |
| T-048 | PENDING | E5 | P0 | Prompt interpretation-v5 gọn (~450 từ/3 lá) + rubric eval v2 có tiêu chí súc tích | T-039, T-042, T-046 | FR-READ-024, FR-OPS-007 |
| T-049 | PENDING | E6 | P0 | Trang kết quả thu gọn: mở sẵn thông điệp chính, ý chính từng lá, lời khuyên | T-039, T-041 | FR-UI-017 |
