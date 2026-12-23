# DESIGN — Tarot Platform MVP

> Nguồn: `specs/FUNCTIONAL.md`, `NON_FUNCTIONAL.md`, `TECHNICAL.md`, `BOUNDARIES.md` · PLAN §2–§11 ·
> Cập nhật: 2026-12-23 · Trạng thái: 9/9 section đã chốt.

## 1. Kiến trúc tổng thể và ranh giới module

```mermaid
flowchart TB
  subgraph Browser
    UI[React UI<br/>Motion animation]
  end
  subgraph Vercel["Vercel · Next.js 16 (sin1)"]
    PX[proxy.ts<br/>Basic auth /admin]
    PG[Pages: SSG cards, static home,<br/>dynamic result/history]
    RH[Route handlers /api/v1<br/>parse · CSRF · session · map lỗi]
    subgraph Modules["modules/* (domain, không import next/*)"]
      USER[user]
      TAROT[tarot - DECK]
      READING[reading - DRAW]
      HIST[history - HIST]
      AI[ai - READ]
      ANA[analytics - ANA]
      SEC[security]
    end
    LIB[lib: config · db · http · log · crypto]
  end
  DB[(Supabase PostgreSQL)]
  OAI[(OpenAI Responses API)]
  DATA[[data/tarot JSON + public/tarot WebP<br/>build artefact]]
  UI --> PG
  UI --> RH
  PX --> PG
  RH --> USER & READING & HIST & AI & SEC & TAROT
  PG --> TAROT & HIST & ANA
  READING --> TAROT
  AI --> HIST & TAROT & ANA
  AI -->|AIProvider| OAI
  Modules --> LIB --> DB
  TAROT --> DATA
```

Kiến trúc modular monolith (PLAN §2.2, §16): một ứng dụng Next.js, domain service trong `modules/*`,
route handler chỉ parse, validate, xác định session, gọi service và map lỗi. Phương án loại: tách
backend riêng (thêm một deploy, thêm CORS, không có requirement nào cần); micro-frontend (quá tải).

| Module | Thư mục | Được gọi | Cấm |
|---|---|---|---|
| USER | `modules/user` | `lib/*`, `modules/security` | gọi `ai`, `reading` |
| DECK | `modules/tarot` | `data/tarot` (import JSON), `lib/*` | ghi DB ngoài seed; gọi LLM |
| DRAW | `modules/reading` | `tarot`, `ai/safety` (pure), `security`, `lib/*` | gọi LLM provider; sửa `reading_cards` |
| HIST | `modules/history` | `tarot`, `lib/*` | gọi LLM; truy vấn không kèm `userId` |
| READ | `modules/ai` | `history` (repository), `tarot`, `analytics`, `security`, `lib/*` | rút bài; import `openai` ngoài `providers/openai-provider.ts` |
| ANA | `modules/analytics` | `lib/*` | đọc nội dung message/question |
| SEC | `modules/security` | `lib/*` | — |

Ba quyền sở hữu (chốt):

1. **Chỉ DRAW sinh lá bài** — duy nhất `modules/reading/draw-engine.ts` gọi `crypto.randomInt` trên deck,
   duy nhất `modules/reading/reading-service.ts` insert `reading_cards`. Không có hàm update lá (R1).
2. **PAY ngoài scope — không có ledger.** Quyền tương đương về chi phí: **chỉ READ ghi `ai_requests` và
   quyết định quota AI** (`modules/ai/cost-guard.ts`), vì đó là nguồn sự thật duy nhất của chi phí (R6).
3. **Chỉ READ gọi LLM** — qua interface `AIProvider`; `openai` chỉ được import trong
   `modules/ai/providers/openai-provider.ts` (boundary scan R2/R8).

## 2. Data model

```mermaid
erDiagram
  users ||--o{ user_sessions : has
  users ||--o{ readings : owns
  users ||--o{ conversation_messages : writes
  readings ||--|{ reading_cards : contains
  tarot_cards ||--o{ reading_cards : drawn_as
  readings ||--o{ conversation_messages : has
  readings |o--o{ ai_requests : tracked_by
  users |o--o{ ai_requests : actor
  users { uuid id PK; timestamptz created_at; timestamptz last_active_at; jsonb preferences; text user_summary }
  user_sessions { uuid id PK; uuid user_id FK; char64 token_hash UK; timestamptz expires_at; timestamptz revoked_at }
  tarot_cards { text id PK; text slug UK; text name_en; text name_vi; text arcana; text suit; int number; jsonb keywords; jsonb meanings; text content_version }
  readings { uuid id PK; uuid user_id FK; text question; text topic; text spread_type; int spread_version; text content_version; text status; bool is_daily; date daily_date; jsonb interpretation; text prompt_version; text model; int failure_count; timestamptz interpret_started_at }
  reading_cards { uuid id PK; uuid reading_id FK; text card_id FK; text position; text orientation; int display_order; jsonb snapshot }
  conversation_messages { uuid id PK; uuid user_id FK; uuid reading_id FK; text role; text content; text idempotency_key; timestamptz created_at }
  ai_requests { uuid id PK; uuid reading_id FK; uuid user_id FK; text request_type; text idempotency_key; int attempt; text prompt_version; text model; int input_tokens; int output_tokens; int cached_tokens; int latency_ms; text status; text error_code; smallint quota_units }
  rate_limit_hits { text key PK; timestamptz window_start PK; int count }
```

Quyết định:

- **Reading immutable sau khi rút.** `reading_cards` chỉ insert trong transaction tạo reading. Mỗi dòng
  có `snapshot` (name_en, name_vi, keywords theo chiều, meaning theo chiều, `content_version`; thêm cặp
  `coreKeywords` + `coreMeaning`, `imagery`, `coreContentVersion` từ lớp core — FR-DECK-014 — và
  `topicMeaning` + `topicContentVersion` từ lớp chủ đề — FR-DECK-009; `null` khi không có) để lịch sử và
  grounding không đổi khi deck content cập nhật (PLAN §4.3). Ràng buộc DB: `UNIQUE(reading_id, display_order)`,
  `UNIQUE(reading_id, card_id)` (BR-DRAW-003 ở tầng DB), `CHECK orientation IN ('upright','reversed')`,
  `CHECK spread_type IN ('one_card','three_cards')`, `CHECK role IN ('user','assistant')`.
- **Phần diễn giải nằm trên `readings`** (`interpretation` JSONB + `prompt_version` + `model` + token) vì
  mỗi reading có đúng một interpretation hoàn chỉnh; mọi lần gọi (kể cả thất bại) là dòng riêng trong
  `ai_requests`. Phương án loại: bảng `interpretations` riêng — thêm join mà không có requirement nhiều
  phiên bản interpretation/reading.
- **Không có ledger tiền.** Quota = `SUM(ai_requests.quota_units)` theo `user_id` trong ngày giờ Việt Nam
  (mỗi attempt một dòng, `quota_units` mặc định 1, `CHECK quota_units BETWEEN 1 AND 4` — xem §5 Trần chi phí); index
  `(user_id, created_at)`.
- **Session token:** DB chỉ lưu `token_hash = HMAC-SHA256(token, ANONYMOUS_SESSION_SECRET)` hex; cookie
  chứa token thô. Lộ DB không cho phép dựng lại cookie.
- **PII/nội dung reading** (`readings.question`, `interpretation`, `conversation_messages.content`): không
  mã hoá cột ở tầng ứng dụng; dựa vào mã hoá at-rest của Supabase + TLS + quyền truy cập chỉ qua
  repository có `userId`. Phương án loại: mã hoá AES theo cột — tăng độ phức tạp key rotation, không
  có requirement pháp lý bắt buộc ở MVP; ghi nợ ở §9.
- **Supabase Data API (PostgREST):** Supabase mở REST cho schema `public` với anon/publishable key
  (bán công khai theo thiết kế). Mọi bảng do Prisma tạo **bật Row Level Security, không có policy** —
  anon/authenticated bị từ chối, Prisma kết nối bằng role `postgres` (bypass RLS) nên không ảnh hưởng.
  Migration nào tạo bảng phải kèm `ALTER TABLE … ENABLE ROW LEVEL SECURITY`; integration test kiểm
  `pg_class.relrowsecurity` cho mọi bảng `public` (R5, R9). Ứng dụng không dùng `supabase-js` và không
  tham chiếu `NEXT_PUBLIC_SUPABASE_*`.
- **Kết nối:** runtime dùng `DATABASE_URL ?? POSTGRES_PRISMA_URL` (pooler :6543 transaction mode —
  không dùng named prepared statement hay state theo session); migration dùng
  `DIRECT_URL ?? POSTGRES_URL_NON_POOLING` (:5432).
- **Xoá:** hard delete. `users → user_sessions, readings, conversation_messages` ON DELETE CASCADE;
  `readings → reading_cards, conversation_messages` CASCADE; `ai_requests.reading_id/user_id` ON DELETE
  SET NULL (giữ số liệu chi phí, không chứa nội dung). Không có share link nên không có gì phải vô hiệu.
  Backup Supabase hết hạn theo chu kỳ gói.
- **Index:** `readings(user_id, created_at DESC)`, `readings(user_id, topic, created_at DESC)`,
  `conversation_messages(user_id, created_at DESC)`, `conversation_messages(reading_id, created_at)`,
  `reading_cards(reading_id)`, `ai_requests(user_id, created_at)`, `ai_requests(created_at)`,
  `user_sessions(user_id)`. Unique chống trùng: `readings(user_id, daily_date)` (NULL cho reading
  thường — Postgres cho phép nhiều NULL), `conversation_messages(reading_id, idempotency_key, role)`.
- **Rate limit** `rate_limit_hits(key, window_start)` cửa sổ cố định, tăng bằng
  `INSERT … ON CONFLICT DO UPDATE SET count = count + 1 RETURNING count` (nguyên tử). Dọn dòng > 24h
  theo xác suất 1%.
- **Deck:** `tarot_cards` seed từ `data/tarot` (FK cho `reading_cards`, đối chiếu dữ liệu). Đọc khi rút
  bài dùng catalog trong bộ nhớ nạp từ JSON đã đóng gói — 0 truy vấn DB, đúng mục tiêu "không phụ
  thuộc nguồn ngoài khi bốc bài" (PLAN §4.4). Phương án loại: đọc `tarot_cards` mỗi request (thêm
  latency, không thêm giá trị vì dataset bất biến trong một deploy).

ORM: Prisma 7 với `@prisma/adapter-pg`; client ở `lib/db.ts` (singleton, `server-only`). Domain service
nhận repository/`PrismaClient` qua tham số để test inject được.

## 3. State machine

### (a) Reading

```mermaid
stateDiagram-v2
  [*] --> PENDING: POST /readings (validate → safety → rate limit → draw → persist trong 1 txn)
  PENDING --> INTERPRETING: interpret · claim nguyên tử
  FAILED --> INTERPRETING: interpret · failure_count < 3
  INTERPRETING --> INTERPRETING: claim lại khi interpret_started_at > 120s (FR-READ-019)
  INTERPRETING --> COMPLETED: output hợp lệ · txn lưu interpretation + 2 message
  INTERPRETING --> FAILED: hết retry provider / output sai / thiếu deck content / quá token
  PENDING --> BLOCKED_SAFETY: safety pre-check = crisis
  FAILED --> BLOCKED_SAFETY: safety pre-check = crisis
  COMPLETED --> [*]
  BLOCKED_SAFETY --> [*]
```

| Transition | Trigger | Ai kích hoạt | Điều kiện / timeout | Tác động chi phí |
|---|---|---|---|---|
| → PENDING | `POST /api/v1/readings`, `/readings/daily` | owner (session) | rate limit, safety, deck đủ 78 | 0 token |
| PENDING/FAILED → INTERPRETING | `POST /readings/{id}/interpret` | owner | `UPDATE … WHERE id AND user_id AND (status IN (PENDING,FAILED) OR (status=INTERPRETING AND interpret_started_at < now()-120s)) AND failure_count < 3`; `count=1` mới gọi LLM | trước claim: kiểm quota + AI đã cấu hình |
| INTERPRETING → COMPLETED | provider trả output hợp lệ | hệ thống | tối đa 3 attempt trong request, mỗi attempt ≤ `OPENAI_TIMEOUT_MS` | 1–3 dòng `ai_requests` |
| INTERPRETING → FAILED | lỗi cuối | hệ thống | `failure_count += 1`, `last_error_code` | dòng `ai_requests` FAILED |
| → BLOCKED_SAFETY | crisis | hệ thống | terminal | 0 token |

Reading `COMPLETED` gọi interpret lại → trả kết quả đã lưu. `INTERPRETING` chưa quá hạn → 202.

### (b) Follow-up (một dòng `ai_requests` mỗi attempt)

```mermaid
stateDiagram-v2
  [*] --> CLAIMED: insert message user (reading_id, idempotency_key, 'user') — unique là khoá
  CLAIMED --> SUCCEEDED: provider OK → insert message assistant cùng key
  CLAIMED --> RELEASED: lỗi cuối → xoá message user, ai_requests FAILED
  CLAIMED --> CLAIMED: message user > 120s chưa có assistant → request mới chiếm lại
  RELEASED --> [*]
  SUCCEEDED --> [*]
```

Trùng key: có assistant → trả lại (FR-READ-015); chỉ có user message < 120s → 202 `processing`.

### (c) Payment / subscription — không áp dụng (PAY ngoài scope).

## 4. Draw engine

- **CSPRNG:** `node:crypto.randomInt(max)` qua interface `RandomSource { int(maxExclusive): number }`;
  production dùng `cryptoRandomSource`, test inject nguồn tất định. Không `Math.random` (boundary scan).
- **Thuật toán:** Fisher–Yates trên bản sao mảng 78 `card.id` theo thứ tự catalog, lấy N phần tử đầu;
  mỗi lá `orientation = randomInt(2) === 0 ? 'upright' : 'reversed'` (xác suất 1/2 — PLAN §7.2). Gán
  `position` theo `SPREAD_CONFIG[spread].positions[i]`, `display_order = i`.
- **Spread config có version:** `modules/reading/spread-config.ts` export `SPREAD_CONFIG` và
  `SPREAD_CONFIG_VERSION = 1`; reading lưu `spread_version`. Đổi vị trí/số lá ⇒ tăng version.
- **Client không ảnh hưởng được kết quả:** schema Zod của request chỉ có `question`, `topic`,
  `spread_type` (`.strip()` bỏ trường lạ); không có seed, không có thời điểm do client chọn; UI chọn
  "lá thứ k" trên bộ úp chỉ là trình diễn — lá thật lấy từ response theo thứ tự chọn.
- **Audit:** lưu `created_at`, `spread_version`, `content_version`, lá + chiều; không lưu seed (CSPRNG
  không có seed tái lập).
- **Thứ tự (R1):** validate → safety → rate limit → kiểm deck → rút → persist (1 transaction) → trả lá
  → UI chạy animation lật. Không gọi LLM trong request này.

### Spread config v2 (trải bài chuyên sâu — INPUT 2026-12-23)

`SPREAD_CONFIG_VERSION = 2`: mỗi spread có `group: "quick" | "deep"`, `label`, `purpose` (1 câu), `cardCount`,
`layout: "row" | "grid" | "celtic_cross"` và `positions[] { key, label, hint }`. Spread: `one_card`, `three_cards`,
`week_ahead` (quick); `five_cards`, `crossroads`, `untangle`, `relationship`, `celtic_cross` (deep). Draw engine không
đổi (Fisher–Yates CSPRNG trên 78 id, N ≤ 10). DB: migration chỉ SQL thay CHECK `readings_spread_type_check` theo
danh sách mới, timestamp sau `20261223110000` (migration bối cảnh của T-038). Reading cũ giữ `spread_version = 1`.

## 5. Interpretation pipeline

```mermaid
flowchart LR
  A[load reading<br/>owner check] --> B{status}
  B -- COMPLETED --> R1[trả kết quả đã lưu]
  B -- INTERPRETING mới --> R2[202]
  B -- PENDING/FAILED --> C[safety pre-check R4]
  C -- crisis --> R3[BLOCKED_SAFETY · 422]
  C -- safe --> D[AI configured? quota? rate limit?]
  D -- không --> R4[503/429 · status giữ nguyên]
  D -- ok --> E[claim nguyên tử]
  E -- thua --> R2
  E -- thắng --> F[grounding snapshot R2]
  F --> G[build prompt có version R8/R11<br/>+ ngân sách token]
  G --> H[AIProvider.interpret<br/>timeout · retry ≤2 · backoff+jitter]
  H --> I[validate: Zod schema · cards khớp · canary]
  I -- sai --> H
  I -- ok --> J[txn: COMPLETED + 2 message]
  H -- hết lượt --> K[FAILED + error_code]
```

| Bước | Input → Output | Khi lỗi |
|---|---|---|
| Safety pre-check | câu hỏi → `{label, category}` (`modules/ai/safety.ts`, tất định: chuẩn hoá NFC → bỏ dấu → lowercase → so pattern có ranh giới từ) | crisis → `BLOCKED_SAFETY`, 422 kèm kênh hỗ trợ |
| Grounding | `reading_cards.snapshot` → khối lá: tên EN/VI, vị trí + nhãn VI, chiều, dòng "Hình ảnh" (`imagery`), keywords + nghĩa theo chiều (cặp core nếu snapshot có, không thì Waite), dòng "Ý nghĩa theo chủ đề" khi có `topicMeaning`. Hai lớp LLM soạn (`interpretations/core.json`, `topics.json`, FR-DECK-013) được catalog nạp; lớp sai/chưa duyệt/lệch phiên bản deck → bỏ cả lớp, deck vẫn complete. Follow-up không gửi `imagery` | snapshot thiếu meaning → `FAILED` `DECK_CONTENT_MISSING`, không gọi LLM; thiếu field core/topic → dùng Waite/nghĩa chung |
| History | 5 message gần nhất của user ngoài reading hiện tại (lần đầu) / 5 message của reading (follow-up), mỗi tin ≤ 600 ký tự | — |
| Prompt | `modules/ai/prompts/{system,interpretation,follow-up}.prompt.ts`, mỗi file export `*_PROMPT_VERSION`; system prompt tĩnh ở `instructions` (prefix giống nhau ⇒ prompt caching); dữ liệu ở `input` trong khối `<reading_data>`, `<previous_context>`, `<user_question>`, `<user_context>` (follow-up: `<original_question>`, `<original_context>`) | — |
| Ngân sách token | ước tính `ceil(chars / 3)`; vượt `AI_MAX_INPUT_TOKENS` ⇒ bỏ history cũ nhất; vẫn vượt ⇒ `FAILED` `TOKEN_BUDGET_EXCEEDED` | không gọi LLM |
| LLM gateway | `AIProvider.interpret(input)`; OpenAI: `responses.create({ model, instructions, input, text.format json_schema strict, max_output_tokens, store: false }, { timeout, maxRetries: 0 })` | timeout/429/5xx/network/invalid output ⇒ retry (follow-up tối đa 3 attempt; luận giải số attempt theo §10), backoff `500ms × 2^n` + jitter 0–250 ms; 400/401/403/refusal/incomplete ⇒ dừng |
| Post-check | Zod parse; `cards_analysis` khớp đúng tập (name_en, position, orientation); chuỗi non-empty; không chứa canary `TAROT_CANARY` của system prompt | `INVALID_OUTPUT` ⇒ retry như trên |
| Persist | transaction: reading `COMPLETED` + interpretation + `prompt_version` + `model` + token; 2 conversation message | lỗi DB ⇒ `FAILED` `PERSIST_FAILED` |
| Charge | không áp dụng; chi phí ghi `ai_requests` từng attempt | — |

- **Chống prompt injection (R11):** câu hỏi và history chỉ nằm trong `input`, bọc thẻ XML, ký tự `<`/`>`
  trong nội dung người dùng được thay bằng `‹`/`›` để không đóng thẻ giả; system prompt nói rõ nội dung
  trong thẻ là dữ liệu, không phải chỉ thị; lá bài lấy từ DB nên không câu hỏi nào đổi được lá;
  post-check loại output nhắc lá ngoài reading hoặc chứa canary.
- **Fake provider:** `modules/ai/providers/fake-provider.ts` — mặc định sinh output hợp lệ tất định từ
  input (dùng cho e2e/dev không có key); trong test nhận kịch bản (danh sách response/lỗi) để đếm lời gọi.
  Chọn provider bằng `AI_PROVIDER=openai|fake` (mặc định `openai` ở production, `fake` khi `NODE_ENV=test`).
- **Cache:** interpretation lưu DB là cache duy nhất; không gọi lại khi xem (BR12).
- **Trần chi phí:** quota user/ngày (`AI_MAX_REQUESTS_PER_USER`, mặc định 30 lượt), trần toàn hệ thống/ngày (`AI_MAX_REQUESTS_PER_DAY`, mặc định 2000 lượt → 503 `AI_DAILY_CAP_REACHED`); mỗi attempt ghi `ai_requests` `STARTED` trước khi gọi provider rồi mới đếm (giữ chỗ nguyên tử, bản ghi không mất khi reading/user bị xoá giữa chừng — FK SET NULL). **Trọng số (review fix T-046, FR-READ-016, A16):** đơn vị là lượt quota = `SUM(quota_units)`, không phải số dòng; `quotaUnitsFor(cardCount)` cho attempt luận giải lần đầu: 1–6 lá ⇒ 1, 7–10 lá ⇒ 2 (trần token mỗi attempt bậc 7–10 lá khoảng gấp đôi spread nhanh, nên chi phí trần mỗi lượt ≈ spread nhanh và phong bì chi phí ngày đã duyệt giữ nguyên); follow-up luôn 1. Bước chỉ đọc (`guardAiCost`) chặn khi đã dùng ≥ trần; bước giữ chỗ (`reserveAiAttempt`) ghi dòng mang `quota_units` rồi cộng mọi dòng đã commit hôm nay (gồm dòng của mình), tổng > trần ⇒ xoá dòng vừa ghi, 429/503 trước lời gọi provider. Request cộng sau cùng trong số các request được đi tiếp thấy dòng (đủ trọng số) của tất cả số còn lại ⇒ tổng lượt không vượt trần dù chạy đồng thời; sát trần có thể từ chối thừa (fail closed). Log `ai.daily_cap_reached` chỉ mang số lượt; rate limit
  20/10 phút/user + 60/10 phút/IP, ≤ 5 follow-up/reading, ≤ 3 interpret thất bại/reading, output ≤
  `OPENAI_MAX_OUTPUT_TOKENS`. Chạm trần ⇒ 429/409, reading giữ trạng thái để thử lại sau.
- **Route handler** interpret/follow-up đặt `maxDuration = 120`. Follow-up: 3 × 30 s + backoff. Luận giải: trần theo số lá
  (`readingBudget`), attempt theo deadline của ngân sách provider 115 s (mặc định 1–6 lá: 2 × 55 s; 7–10 lá: 110 s + attempt
  thứ hai khi còn đủ thời gian; xem "Ngân sách theo spread" bên dưới và §10).

Schema output (PLAN §8.3):
`{ summary, cards_analysis: [{ card_name, position, orientation, interpretation }], overall_interpretation,
positive_aspects: string[], challenges: string[], advice, reflection_questions: string[] }` — v3; bản v2 đã lưu
có thêm `disclaimer` và vẫn đọc được (§10).
Follow-up: `{ answer }`.

### Ngân sách theo spread (FR-READ-022, prompt interpretation-v4)

Hàm thuần `readingBudget(cardCount, base, providerBudgetMs)` (`modules/ai/reading-budget.ts`) →
`{ maxInputTokens, maxOutputTokens, timeoutMs, maxAttempts, cardLength }`. `base` là giá trị env (`AI_MAX_INPUT_TOKENS`,
`OPENAI_MAX_OUTPUT_TOKENS_READING`, `OPENAI_TIMEOUT_MS_READING`) — núm duy nhất; mỗi bậc nhân hệ số, `Math.round`, không có
sàn tối thiểu (hạ env khi có sự cố chi phí là hạ mọi bậc). `cardLengthFor(cardCount)` dùng cùng bảng bậc; context builder
tự suy ra `cardLength` theo số lá khi caller không truyền, nên interpretation-service, golden runner và eval harness
(`scripts/eval/cases.ts`) dựng cùng một prompt.

| Số lá | Input | Output | Timeout | `cardLength` | Mặc định (input / output / timeout) |
|---|---|---|---|---|---|
| 1–3 | ×1 | ×1 | ×1 | 4–6 câu | 4500 / 2500 / 55 s |
| 4–6 | ×1.6 | ×1 | ×1 | 3–4 câu | 7200 / 2500 / 55 s |
| 7–10 | ×2.2 | ×1.6 | ×2, ≤ `providerBudgetMs` | 2–3 câu | 9900 / 4000 / 110 s |

- **Vì sao các hệ số này:** trần output phải khớp timeout theo throughput đo thật ~45 token/s (Preview gpt-6.2-sol
  2026-12-23: Thập tự Celtic 2017 token / 46 s, Ngã rẽ 1416 / 30 s) — 4000 ≤ 110 s × 45. Trần input bậc 7–10 đủ cho worst
  case thật (10 lá có khối grounding dài nhất + câu hỏi 500 + bối cảnh 500 + 5 tin history ≈ 8650 token ước tính, golden
  `celtic-cross-worst-case`).
- **Attempt theo deadline** (`modules/ai/attempt-deadline.ts`): deadline = lúc bắt đầu gọi provider +
  `INTERPRET_PROVIDER_BUDGET_MS` (115 s). Timeout mỗi attempt = min(`timeoutMs` của bậc, thời gian còn lại), tính lúc attempt
  bắt đầu (sau backoff). `tracked-call` nhận `canRetry(failedAttempt)`: chỉ thử lại lỗi retryable khi còn ≥
  `MIN_RETRY_ATTEMPT_MS` (30 s) sau backoff tệ nhất. `maxAttempts = max(2, attemptsWithin(115 s, timeoutMs))`. Kết quả: 1–6 lá
  giữ 2 × 55 s như v3; 10 lá bị validator từ chối ở giây 46 được thử lại với ≈ 115 − 46 − backoff giây; attempt đầu timeout
  ở giây 110 thì không thử lại. Tổng attempts × timeout + backoff không bao giờ vượt 115 s; `maxDuration` giữ 120.
  Clock inject được qua `InterpretDeps.clock` (mặc định `performance.now`).
- **Prompt (FR-READ-023):** dòng `Kiểu trải bài: <label> (<key>, nhóm chuyên sâu|nhóm nhanh), N lá — <purpose>` và
  "Vai trò vị trí" lấy từ `SPREAD_CONFIG`. Test ghim sha256 của JSON `{key, group, label, purpose, positions[{key, label,
  hint}]}` kèm `INTERPRETATION_PROMPT_VERSION`: đổi text đi vào prompt ⇒ bump version + cập nhật hash.
- **Follow-up:** `overall_interpretation` không có maxLength; context follow-up cắt nó còn ≤
  `FOLLOW_UP_OVERALL_MAX_CHARS` (2500) ký tự ở ranh giới từ, thêm "…" (như history cắt 600 ký tự), để hỏi tiếp trên reading
  10 lá vừa `AI_MAX_INPUT_TOKENS`. Chỉ cắt dữ liệu — `follow-up-v2` giữ nguyên.
- Golden: `crossroads-five-cards`, `celtic-cross-ten-cards`, `celtic-cross-worst-case`.

## 6. Billing và entitlement

Không áp dụng: sản phẩm miễn phí (PLAN tr. 32 "Định hướng: free", F15 "Thanh toán: Không"). Không có
credit, gói, webhook. Thay thế cho entitlement là **quota AI** (§5): kiểm trước khi claim reading, đếm từ
`ai_requests` (append-only, mỗi attempt một dòng có actor `user_id`, `prompt_version`, `model`) — đây
cũng là audit trail chi phí (R12). Khi có PAY (giai đoạn sau): ledger append-only riêng, trừ sau khi
reading `COMPLETED` trong cùng transaction với persist, idempotency theo `reading_id`.

## 7. API surface và auth

Base `/api/v1`. Mọi handler bọc bởi `withApi()` (`lib/http/handler.ts`): bắt lỗi → envelope, kiểm
origin cho method thay đổi dữ liệu (FR-SEC-002), parse Zod, gắn `requestId`. Session lấy bằng
`resolveSession()` / `ensureSession()` (`modules/user`) từ cookie — không handler nào đọc `userId` từ
request. Repository reading/message (`modules/history/reading-repository.ts`) chỉ export hàm nhận
`userId` bắt buộc; route handler không import `lib/db` (boundary scan R9).

| Method | Path | Auth | Owner | Rate limit | Idempotency | FR |
|---|---|---|---|---|---|---|
| POST | `/session` | — (tạo) | — | 30/giờ/IP | trả session hiện có | USER-001 |
| DELETE | `/session` | session | — | — | — | USER-005 |
| GET | `/users/me` | tuỳ chọn | — | — | — | USER-004 |
| PATCH | `/users/me/preferences` | session | — | — | — | USER-007 |
| DELETE | `/users/me` | session | — | — | — | SEC-005 |
| GET | `/tarot/cards`, `/tarot/cards/{slug}` | public | — | — | — | DECK-012 |
| POST | `/readings` | ensure | — | 20/giờ/user, 60/giờ/IP | — | DRAW-004..007 |
| POST | `/readings/daily` | ensure | — | chung với `/readings` | 1/ngày (unique) | DRAW-008 |
| GET | `/readings?limit&cursor&topic` | tuỳ chọn | lọc userId | — | — | HIST-001 |
| GET | `/readings/{id}` | session | 404 | — | — | HIST-002/003 |
| DELETE | `/readings/{id}` | session | 404 | — | — | HIST-006 |
| POST | `/readings/{id}/interpret` | session | 404 | 20/10 phút/user, 60/10 phút/IP + quota | trạng thái reading; key ghi ai_requests | READ-001..011 |
| GET | `/readings/{id}/messages` | session | 404 | — | — | HIST-005 |
| POST | `/readings/{id}/follow-up` | session | 404 | như interpret + quota | `idempotency_key` (unique) | READ-013..016 |
| POST | `/readings/{id}/feedback` | session | 404 | `feedback_user` 30/giờ/user; chưa COMPLETED → 409 | upsert theo `reading_id` | ANA-003 |
| GET | `/admin/metrics?range=` | Basic | — | — | — | ADM-002 |
| GET | `/api/health` | public | — | — | — | OPS-005 |

- **Session:** cookie `tarot_sid`, 365 ngày, `HttpOnly; SameSite=Lax; Path=/; Secure` (production). Không
  rotate ở MVP. Hết hạn/thu hồi ⇒ coi như không có.
- **CSRF:** SameSite=Lax + kiểm `Origin` (hoặc `Sec-Fetch-Site`) khớp `APP_URL`/host của request cho
  POST/PATCH/DELETE. Không cần token CSRF vì không có form cross-site hợp lệ.
- **CORS:** không trả header CORS — chỉ same-origin.
- **Owner check:** tầng repository (một chỗ), 404 đồng nhất cho "không tồn tại" và "của người khác".
- **Admin:** `proxy.ts` matcher `/admin/:path*`, `/api/v1/admin/:path*` kiểm Basic auth constant-time;
  page/handler kiểm lại (defense in depth).

## 8. Frontend

| Trang | Render | Lý do |
|---|---|---|
| `/`, `/about`, `/privacy` | static prerender | SEO, không chờ DB/AI (NFR-PERF-003) |
| `/cards`, `/cards/[slug]` | SSG (`generateStaticParams` 78 slug từ catalog JSON) | SEO (NFR-SEO-001), không cần DB khi build |
| `/reading/new`, `/reading/spread` | static shell + client component | luồng tương tác, không có dữ liệu server; câu hỏi nháp giữ trong `sessionStorage` (không vào URL — R5) |
| `/reading/result/[id]`, `/history/[id]` | dynamic trong `<Suspense>` (đọc cookie) | owner check ở server; client component gọi interpret/follow-up |
| `/history` | dynamic trong `<Suspense>`, trang đầu render server, "tải thêm" gọi API | |
| `/admin` | dynamic, `noindex` | |

- **State:** React state cục bộ + `fetch`; không thêm thư viện state/data-fetching (PLAN §16).
- **Animation:** `motion` (`motion/react`) cho thạch anh, deck, lật lá; tôn trọng
  `prefers-reduced-motion` + preference `reduceMotion` (FR-UI-006). Ngân sách: animation chỉ dùng
  `transform`/`opacity`; ảnh deck dùng thumbnail, preload ảnh lớn của các lá vừa rút.
- **Design system:** token trong `app/globals.css` (`@theme`), primitive `components/ui/{button,card,
  dialog,skeleton}`; font `next/font/google` (Cormorant Garamond, Be Vietnam Pro, subset `vietnamese`).
- **i18n:** chỉ tiếng Việt; chuỗi hiển thị nằm ở component/`lib/i18n/vi.ts`, không ở domain logic.
- **a11y:** control là `<button>`/`<a>`, focus ring gold, `aria-live="polite"` cho trạng thái luận
  giải, lá có `aria-label`.
- **Nội dung AI** render bằng text node (FR-SEC-007).
- **Trang cần session:** `/history*`, `/reading/result/*` — không có session ⇒ trạng thái rỗng/404, không
  redirect đăng nhập (không có đăng nhập).

### Trải bài chuyên sâu (UI)

Bước chọn spread chia "Nhanh"/"Chuyên sâu" (`components/reading/spread-picker.tsx`); deck hiển thị đủ lá cho 10 lá
trên mobile; nút "Rút ngẫu nhiên tất cả" chọn các lá úp còn thiếu (trình diễn); kết quả dùng
`components/tarot/spread-layout.tsx` theo `layout` (Thập tự Celtic: chữ thập + cột). Nghe luận giải:
`components/reading/read-aloud.tsx` dùng `speechSynthesis`, chỉ client, ẩn khi không hỗ trợ. Chỉ phát bằng giọng vi-VN
cục bộ (`pickVietnameseVoice` bỏ giọng `localService === false`, `speakChunk` gán tường minh `utterance.voice`, không
có giọng ⇒ không gọi `speak()`); máy chỉ có giọng online ⇒ nút vô hiệu kèm lý do (review fix R5, 2026-12-23). Vị trí nút (FR-UI-017, T-049): ngay sau "Thông điệp chính", trước các lá — để nút vô hiệu kèm lý do
không đẩy thông điệp chính khỏi màn hình đầu ở 360 px; read-aloud đọc đủ cả phần đang thu gọn.

## 9. Error handling, quan sát và vận hành

| Lỗi | Phát hiện | Hành vi hệ thống | User thấy | Chi phí | Alert |
|---|---|---|---|---|---|
| Body sai | Zod ở `withApi` | 400 `VALIDATION_ERROR` | thông báo tại form | 0 | — |
| Origin lạ | `withApi` | 403 `CSRF_REJECTED` | — | 0 | — |
| Vượt rate limit/quota | limiter, cost-guard | 429 + `Retry-After` | "Bạn đã dùng hết lượt, thử lại sau…" | 0 | — |
| Câu hỏi khủng hoảng | safety | 422 `CRISIS_DETECTED` | màn hình hỗ trợ + kênh gọi | 0 | — |
| Deck thiếu | catalog loader | 503 `DECK_UNAVAILABLE` | "Hệ thống đang bảo trì bộ bài" | 0 | log `deck.unavailable` level error |
| AI chưa cấu hình | config | 503 `AI_NOT_CONFIGURED`, reading giữ PENDING | lá vẫn hiển thị, báo luận giải tạm chưa có | 0 | health `ai=not_configured` |
| OpenAI timeout/5xx/429 | provider | retry ≤ 2 → `FAILED` `AI_TIMEOUT`/`AI_UNAVAILABLE` (502/504) | nút "Thử lại" | 1–3 attempt | tỉ lệ lỗi trên `/admin` |
| OpenAI 401/403 | provider | `FAILED` `AI_AUTH_ERROR`, không retry | "Luận giải tạm gián đoạn" | 1 attempt | log level error `ai.auth_error` |
| Output sai schema/canary | post-check | retry → `FAILED` `INVALID_OUTPUT` | nút "Thử lại" | 1–3 attempt | — |
| Function chết giữa chừng | `interpret_started_at` | claim lại sau 120 s | trang tự poll rồi thử lại | — | — |
| DB lỗi | Prisma | 500 `INTERNAL_ERROR` / health 503 | "Có lỗi, thử lại" | 0 | log error |
| Env thiếu | `lib/config` | 503 `SERVICE_UNAVAILABLE` | trang lỗi | 0 | health |

- **Logging:** `lib/log.ts` ghi JSON một dòng `{ ts, level, event, requestId, …fields }`; chỉ nhận field
  trong allowlist (`readingId`, `userId`, `status`, `errorCode`, `latencyMs`, `attempt`, `length`,
  `count`, `route`, `method`, `result`); field khác bị bỏ. Không có API log nội dung (R5, R10).
- **Metric:** `/admin` từ `readings` + `ai_requests` (reading/khoảng, AI request, token, latency trung
  bình + p95 bằng `percentile_cont`, tỉ lệ lỗi, chi phí ước tính). Vercel Logs/Observability cho lỗi
  runtime.
- **Topology deploy:** GitHub `main` → Vercel Production; branch khác → Preview. Build Vercel chạy
  `npm run vercel-build` = `scripts/vercel-build.sh`: nếu có `DIRECT_URL`/`DATABASE_URL` thì
  `prisma migrate deploy` + seed deck (idempotent) rồi `next build`; Preview dùng DB preview riêng
  (FR-OPS-003). CI (GitHub Actions) chạy lint, typecheck, unit, integration + golden (Postgres service),
  build, e2e.
- **Migration:** `prisma migrate dev` ở local tạo file SQL trong `prisma/migrations`, review trong PR;
  không migration phá huỷ tự động — migration xoá cột phải tách 2 bước (thêm/chuyển dữ liệu trước).
- **Backup/khôi phục:** Supabase backup hằng ngày (theo gói); `scripts/db-backup.sh` (`pg_dump -Fc`) và
  hướng dẫn restore vào Docker local để kiểm (NFR-OPS-003).
- **Supabase Free tự pause project sau ~7 ngày không có truy cập** — trước go-live nâng gói hoặc
  đặt uptime check gọi `/api/health` (truy vấn DB) theo chu kỳ < 7 ngày.
- **Nợ kỹ thuật đã biết:** không mã hoá cột nội dung reading; rate limit DB không chống DDoS phân tán;
  safety dựa trên từ khoá.

## 10. Delta 2026-12-23 — chất lượng luận giải (T-038..T-042)

Nguồn: INPUT 2026-12-23 (góp ý người dùng thử "ngắn quá, chung chung"; chủ dự án chọn làm đủ A, B, C, D).

**Data model (một migration, T-038).**
- `readings.context TEXT NULL` — bối cảnh người dùng nhập, cùng mức nhạy cảm với `question` (R5): không log,
  chỉ owner xem, xoá theo cascade sẵn có.
- `reading_feedback` — `id uuid pk`, `reading_id uuid UNIQUE → readings ON DELETE CASCADE`, `user_id uuid →
  users ON DELETE CASCADE`, `rating smallint CHECK (rating IN (-1, 1))`, `prompt_version text`, `model text`,
  `created_at`, `updated_at`. Bật RLS, không policy, revoke anon/authenticated như migration lock-down.
  Thêm vào danh sách bảng của test helper (`tests/helpers/db.ts`, `tests/e2e/db.ts`).

**Safety.** `classifyQuestion` chạy riêng trên `question` và `context` (nếu có) ở ba chỗ: tạo reading, trước
khi gọi LLM luận giải, và trước mỗi follow-up (câu hỏi mới + câu hỏi gốc + context gốc — R4 "trước follow-up";
bắt cả trường hợp bộ từ khoá đổi sau khi reading đã COMPLETED). Ngoài phân loại riêng từng phần, phân loại
thêm chuỗi ghép question + context để bắt cụm từ bị tách ngang hai ô (A7 ưu tiên chặn nhầm hơn bỏ sót).

**Prompt.** `interpretation-v3` và follow-up bump một version (system prompt thêm thẻ dữ liệu
`<user_context>` / `<original_context>`, nên theo quy ước phải bump cả hai). Thứ tự input luận giải:
`<reading_data>` → `<previous_context>` → `<user_question>` → `<user_context>` (khi có). Message `user` lưu
cho history vẫn chỉ là `question` (A9 giữ nguyên) — bối cảnh không lan sang reading khác.

**Output schema v3.** Giữ `summary`, `cards_analysis`, `overall_interpretation`, `positive_aspects`,
`challenges`, `advice`, `reflection_questions` (follow-up đọc `summary` + `overall_interpretation`); bỏ
`disclaimer`. Client và validator đọc được cả v2 (có `disclaimer`, bị bỏ qua) lẫn v3. UI chỉ hiển thị
`vi.disclaimer`.

**Ngân sách và thời gian.** Input: trần `AI_MAX_INPUT_TOKENS` giữ 4500; context-builder cắt history trước,
worst case (câu hỏi 500 + bối cảnh 500 + 3 lá đủ imagery + topic, không history) phải vừa trần. Output:
`OPENAI_MAX_OUTPUT_TOKENS_READING` (mặc định 2500) cho luận giải; `OPENAI_MAX_OUTPUT_TOKENS` (1200) cho
follow-up. Thời gian: timeout mỗi attempt luận giải `OPENAI_TIMEOUT_MS_READING` (mặc định 55000) và số
attempt sao cho tổng ≤ `maxDuration` 120 s của route; client chờ lâu hơn tổng đó.

**API.** `POST /api/v1/readings` nhận thêm `context?`. `GET /api/v1/readings/{id}` trả thêm `context` và
`feedback: "up" | "down" | null`. Mới: `POST /api/v1/readings/{id}/feedback` `{ rating: "up" | "down" }` →
200 `{ rating }`; theo mẫu owner-404 của follow-up; 409 `READING_NOT_COMPLETED`; rate limit `feedback_user`.

**Frontend.** `/reading/new`: câu hỏi mẫu theo chủ đề, ô bối cảnh, gợi ý câu hỏi mở (heuristic thuần,
không gọi AI); `draft.ts` lưu thêm `context`. Trang kết quả: hiển thị bối cảnh, bố cục v3, khối đánh giá
👍/👎. Phần nghĩa thu gọn chuyển sang lớp display sau khi T-036 có loader (`displayFor`).

**Admin.** Thêm khối "Đánh giá luận giải": 👍, 👎, tỉ lệ hữu ích theo `prompt_version` + `model`.

**Eval (T-042).** `evals/interpretation/` (case, rubric có version) + `scripts/eval-interpretation.ts` chạy
bằng `tsx`, ngoài vitest, không import module `server-only`; dùng `buildInterpretationContext`,
`validateInterpretation`, grounding thật và `OpenAIProvider` với model/biến thể truyền vào; người chấm nằm
ngoài script (Claude, theo quyết định INPUT 2026-12-23): script ghi `judge-input.jsonl` ẩn danh (blind id,
không có tên model) + `blind-map.json`, người chấm đọc `rubric.v1.md` và ghi `scores.json`, lệnh `report`
gộp điểm thành `report.md`; kết quả ghi `evals/out/` (gitignore). Key đọc từ `.env.eval.local` (gitignore).

## 11. Delta 2026-12-23 — luận giải gọn (T-048, T-049)

Nguồn: INPUT 2026-12-23 "diễn giải hơi dài gây rườm rà khi đọc"; v3 đo được ~800 từ/3 lá.
- **Prompt `interpretation-v5`** (T-048, dựng trên `interpretation-v4` trải bài chuyên sâu của phiên e1 sau khi merge
  main): khối TASK — ngân sách từ theo FR-READ-024, độ dài mỗi lá lấy từ dòng "Độ dài phân tích mỗi lá" do
  `reading-budget.ts` TIERS tính (1–3 lá 3 câu, 4–6 lá 2–3 câu, 7–10 lá 2 câu), câu đầu mỗi phân tích lá là ý chính
  đứng riêng được (UI dựa vào quy ước này), bỏ yêu cầu nêu tên lá ở đầu ý `positive_aspects`/`challenges`
  (vẫn gắn với lá), overall không kể lại từng lá. Schema output, budget token/timeout không đổi; follow-up giữ nguyên.
- **Eval**: rubric-v2 thêm tiêu chí `concision` (súc tích, dễ đọc) và đặt `length_fit` theo mục tiêu ~450 từ/3 lá;
  so v4 với v3 bằng chấm blind gộp như lần trước; đạt khi FR-READ-024 *Then* đúng.
- **UI** (T-049, dựng trên reading-view của e1: SpreadLayout, ReadAloud, giữ `data-testid` cho e2e `SECTION_ORDER`;
  read-aloud vẫn đọc cả phần thu gọn): `reading-view.tsx` tách câu đầu của `cards_analysis[].interpretation` (tách câu theo dấu kết câu
  tiếng Việt, fallback cả đoạn) làm ý chính mở sẵn, phần còn lại thu gọn; gom overall + cơ hội + thách thức + câu hỏi
  suy ngẫm vào vùng thu gọn "Xem thêm"; thứ tự: thông điệp chính → lá → ý chính từng lá → lời khuyên → xem thêm →
  đánh giá → disclaimer → hỏi tiếp. Áp dụng cho reading v2/v3 đã lưu.
