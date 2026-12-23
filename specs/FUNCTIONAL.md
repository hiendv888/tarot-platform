# SRS — FUNCTIONAL

> Nguồn: `docs/Lên kế hoạch website tarot.pdf` (`PLAN`) · INPUT 2026-12-23 · Cập nhật: 2026-12-23
> Quy ước: mỗi FR = một hành vi kiểm thử được; EARS + Given/When/Then; Priority Must/Should/Could/Won't.
> `PLAN §x` trỏ mục của Solution Design (phần 2, tr. 33–81) trừ khi ghi `PLAN-1 §x` (phần đề xuất, tr. 1–32).
> Lỗi API dùng envelope `{ "error": { "code", "message" } }`; mã lỗi in hoa ghi trong FR.

## 1. USER — Định danh ẩn danh

**FR-USER-001** — *Event-driven.* WHEN một request cần định danh (tạo reading, tạo session) đến mà
không có session hợp lệ, the system SHALL tạo bản ghi `users` + `user_sessions`, sinh session token
≥ 256 bit bằng CSPRNG, chỉ lưu HMAC-SHA256(token, `ANONYMOUS_SESSION_SECRET`), và set cookie
`tarot_sid` với `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age` 365 ngày, `Secure` ở production.
*Given* trình duyệt không có cookie, *When* gọi `POST /api/v1/session`, *Then* response 200 có
`Set-Cookie: tarot_sid=…; HttpOnly; SameSite=Lax`, DB có đúng 1 user + 1 session, và cột `token_hash`
khác giá trị cookie.
Priority: Must. Nguồn: PLAN §5.1, §5.2, PLAN-1 §6.1. Liên quan: R9, R10, NFR-SEC-002.

**FR-USER-002** — *Ubiquitous.* The system SHALL xác định người dùng hiện tại chỉ từ cookie session
phía server, và SHALL bỏ qua mọi `user_id`/`userId` do client gửi trong body, query hoặc header.
*Given* user A có session, *When* A gọi API kèm `{"user_id": "<id của B>"}`, *Then* thao tác áp dụng
cho A, không bao giờ cho B.
Priority: Must. Nguồn: PLAN §5.3. Liên quan: R9, BR-HIST-001.

**FR-USER-003** — *Unwanted.* IF cookie chứa token không tồn tại, sai định dạng, hết hạn hoặc đã thu
hồi, THEN the system SHALL coi như không có session (không trả lỗi lộ lý do), và chỉ tạo session mới
khi request đó cần định danh.
*Given* cookie `tarot_sid` có token đã revoke, *When* gọi `GET /api/v1/readings`, *Then* response 200
với danh sách rỗng; *When* gọi `POST /api/v1/readings`, *Then* một user mới được tạo.
Priority: Must. Nguồn: PLAN §5.2 (expires_at, revoked_at). Liên quan: R9.

**FR-USER-004** — *Event-driven.* WHEN client gọi `GET /api/v1/users/me`, the system SHALL trả
`{ user: { id, created_at, preferences } }` cho session hợp lệ, hoặc `{ user: null }` khi chưa có
session, và SHALL không tạo user mới trong request này.
*Given* không có cookie, *When* gọi `GET /api/v1/users/me`, *Then* 200 `{ "user": null }` và bảng
`users` không đổi.
Priority: Must. Nguồn: PLAN §9.1 `/users/me`. Liên quan: R9.

**FR-USER-005** — *Event-driven.* WHEN client gọi `DELETE /api/v1/session`, the system SHALL đặt
`revoked_at` cho session hiện tại và xoá cookie, giữ nguyên dữ liệu reading.
*Given* session hợp lệ, *When* gọi `DELETE /api/v1/session`, *Then* response xoá cookie, và request
tiếp theo với token cũ được coi là không có session.
Priority: Should. Nguồn: PLAN §5.3 "chức năng revoke session", backlog USER-007. Liên quan: R12.

**FR-USER-006** — *State-driven.* WHILE một user đã có 5 session còn hiệu lực, the system SHALL thu
hồi session cũ nhất khi tạo session mới cho user đó.
*Given* user có 5 session hiệu lực, *When* hệ thống tạo session thứ 6 cho user đó, *Then* session có
`created_at` nhỏ nhất bị `revoked_at` và số session hiệu lực vẫn là 5.
Priority: Could. Nguồn: PLAN §5.3 "giới hạn số session trên user" [ASSUMED A12]. Liên quan: NFR-SEC-002.

**FR-USER-007** — *Event-driven.* WHEN client gọi `PATCH /api/v1/users/me/preferences` với các key
cho phép (`reduceMotion: boolean`, `defaultSpread: one_card|three_cards`), the system SHALL lưu vào
`users.preferences` và từ chối key lạ bằng 400 `VALIDATION_ERROR`.
*Given* session hợp lệ, *When* gửi `{"reduceMotion": true}`, *Then* `GET /api/v1/users/me` trả
`preferences.reduceMotion = true`; *When* gửi `{"isAdmin": true}`, *Then* 400.
Priority: Should. Nguồn: PLAN backlog USER-010, §4.2 `preferences`. Liên quan: FR-UI-006.

**FR-USER-008** — *Event-driven.* WHEN session hợp lệ được dùng, the system SHALL cập nhật
`users.last_active_at` tối đa một lần mỗi giờ.
*Given* `last_active_at` cách đây 10 phút, *When* user gọi API, *Then* `last_active_at` không đổi;
*Given* cách đây 2 giờ, *Then* được cập nhật.
Priority: Could. Nguồn: PLAN §4.2 `last_active_at`. Liên quan: NFR-PERF-004.

## 2. DECK — Dataset 78 lá, crawler, thư viện lá

**FR-DECK-001** — *Event-driven.* WHEN chạy `python crawler/main.py --mode fetch`, the system SHALL
tải các nguồn trong source registry (văn bản Waite qua *The Illustrated Key to the Tarot* — Project Gutenberg #43548,
ảnh RWS từ Wikimedia Commons) về `crawler/.cache/raw/`, lưu kèm source URL, license, thời điểm tải và
checksum, và SHALL bỏ qua nguồn có checksum/ETag không đổi.
*Given* cache đã có bản tải trước với cùng checksum, *When* chạy lại `--mode fetch`, *Then* không file
raw nào bị ghi lại và log báo `unchanged`.
Priority: Must. Nguồn: PLAN §6.2, PLAN-1 §4.2–4.3, yêu cầu gốc tr. 1 "crawler đầy đủ thông tin lá bài
về local server". Liên quan: R2.

**FR-DECK-002** — *Event-driven.* WHEN chạy `--mode normalize`, the system SHALL trích cho đủ 78 lá
các trường: `id` ổn định (`major_00`…`pentacles_14`), `slug`, `name_en`, `arcana`, `suit`, `number`,
`keywords.upright/reversed`, `meaning.upright/reversed` (nguyên văn tiếng Anh của Waite),
`description`, `source_reference`, `license`.
*Given* raw text Gutenberg, *When* normalize, *Then* `the-fool` có `meaning.upright` chứa "Folly" và
`meaning.reversed` chứa "Negligence", và `ten-of-cups` có `suit = "cups"`, `number = 10`.
Priority: Must. Nguồn: PLAN §6.1, PLAN-1 §4.1. Liên quan: R2.

**FR-DECK-003** — *Event-driven.* WHEN chạy `--mode fetch` cho ảnh rồi `--mode export`, the system
SHALL lưu cho mỗi lá một ảnh WebP (cạnh dài ≤ 900 px) và một thumbnail WebP (cạnh dài ≤ 300 px) tại
`public/tarot/cards/{slug}.webp` và `public/tarot/cards/thumbs/{slug}.webp`, kèm URL nguồn và license.
*Given* fetch ảnh thành công, *When* export, *Then* 78 cặp file tồn tại và mỗi file ≤ 200 KB.
Priority: Must. Nguồn: PLAN §6.3, PLAN-1 §4.4, backlog DATA-006. Liên quan: NFR-PERF-001.

**FR-DECK-004** — *Unwanted.* IF dataset thiếu lá, trùng `id`/`slug`, có `meaning` rỗng, thiếu ảnh,
hoặc sai JSON schema, THEN `--mode validate` SHALL in báo cáo lỗi theo từng lá và thoát với mã khác 0.
*Given* dataset có 77 lá, *When* validate, *Then* exit code ≠ 0 và báo cáo nêu "expected 78 cards, got 77".
Priority: Must. Nguồn: PLAN §6.2 yêu cầu crawler, backlog DATA-007/008. Liên quan: R7.

**FR-DECK-005** — *Event-driven.* WHEN chạy `--mode export`, the system SHALL ghi
`data/tarot/cards/{major|wands|cups|swords|pentacles}/{slug}.json`, `data/tarot/manifest.json`
(`content_version`, số lá theo nhóm, checksum từng file) và `data/tarot/schema.json`.
*Given* normalize + validate pass, *When* export, *Then* manifest có `counts.major = 22`,
`counts.total = 78` và `content_version` dạng `YYYY.MM.DD-N`.
Priority: Must. Nguồn: PLAN §6.1 cây thư mục, backlog DATA-010. Liên quan: R8.

**FR-DECK-006** — *Optional.* WHERE lớp tiếng Việt có mặt trong `data/tarot/i18n/vi.json`, the system
SHALL hiển thị `name_vi`, `keywords_vi`, `meaning_vi` (bản dịch Waite) trên trang `/cards/{slug}` kèm
nhãn trạng thái duyệt (`review_status`); grounding cho AI theo FR-DECK-014, không dùng `vi.json`.
*Given* `the-fool` có `name_vi = "Chàng Khờ"` và `review_status = "approved"`, *When* mở `/cards/the-fool`,
*Then* trang hiện "Chàng Khờ", ý nghĩa tiếng Việt, trích dẫn gốc tiếng Anh, và không có thông báo
"bản dịch nháp"; *Given* `review_status = "draft"`, *Then* có thông báo đó.
Priority: Should. Nguồn: PLAN §6.1 "Tên tiếng Việt", "Normalize Vietnamese Data" §6.2, INPUT 2026-12-23
(chủ dự án duyệt bản dịch) [A2 đã chốt]. Liên quan: R2.

**FR-DECK-007** — *Event-driven.* WHEN chạy lệnh seed (`npm run db:seed`), the system SHALL upsert 78
bản ghi `tarot_cards` theo `slug` với `content_version` của manifest, idempotent khi chạy lại.
*Given* DB đã seed cùng `content_version`, *When* seed lần hai, *Then* vẫn đúng 78 bản ghi, không lỗi
unique.
Priority: Must. Nguồn: PLAN §6.2 "Import PostgreSQL", backlog DATA-009. Liên quan: FR-OPS-003.

**FR-DECK-008** — *Unwanted.* IF dataset trong ứng dụng không load được hoặc không đủ 78 lá hợp lệ
lúc runtime, THEN the system SHALL từ chối rút bài với 503 `DECK_UNAVAILABLE` và không diễn giải.
*Given* catalog báo 77 lá, *When* gọi `POST /api/v1/readings`, *Then* 503 `DECK_UNAVAILABLE` và không
có reading nào được tạo.
Priority: Must. Nguồn: PLAN §6.2 "kiểm tra đủ 78 cards". Liên quan: R7.

**FR-DECK-009** — *Optional.* WHERE lớp `data/tarot/interpretations/topics.json` có đoạn cho đúng lá,
chủ đề (`love`, `career`, `finance`, `family`) và chiều của reading, với `review_status` thuộc
{`llm-reviewed`, `approved`} và `deck_content_version` khớp deck, the system SHALL chép đoạn đó vào
snapshot lá lúc rút bài và đưa vào grounding của luận giải lần đầu (prompt `interpretation-v2`); chủ đề
`general`, đoạn `null`, hoặc lớp không hợp lệ thì chỉ dùng nghĩa chung.
*Given* lá `two-of-cups` xuôi có `love.upright` và reading chủ đề `love`, *When* build prompt, *Then*
khối `<card>` của lá chứa đoạn đó sau dòng nghĩa chung; *Given* reading chủ đề `general` hoặc đoạn
`null`, *Then* prompt chỉ chứa nghĩa chung.
Priority: Should. Nguồn: PLAN §6.1 "Ý nghĩa theo tình yêu/công việc/tổng quan", INPUT 2026-12-23
[A6 đã chốt]. Liên quan: R2, R8.

**FR-DECK-010** — *Event-driven.* WHEN người dùng mở `/cards`, the system SHALL hiển thị 78 lá nhóm
theo Major Arcana và 4 bộ Minor, mỗi lá có thumbnail, tên tiếng Việt và tiếng Anh, liên kết tới
`/cards/{slug}`, và cho phép lọc theo tên (có dấu hoặc không dấu) ngay trên trang.
*Given* trang `/cards`, *When* gõ "kho", *Then* "Chàng Khờ" (The Fool) còn hiển thị.
Priority: Must. Nguồn: PLAN F12, backlog HIST-005, HIST-007, PLAN-1 §1.2 `/cards`. Liên quan: NFR-SEO-001.

**FR-DECK-011** — *Event-driven.* WHEN người dùng mở `/cards/{slug}`, the system SHALL hiển thị ảnh,
tên, keywords và ý nghĩa xuôi/ngược, mô tả, nguồn và license; slug không tồn tại trả 404.
*Given* slug `khong-ton-tai`, *When* mở `/cards/khong-ton-tai`, *Then* HTTP 404.
Priority: Must. Nguồn: PLAN backlog HIST-006, PLAN-1 §1.2 `/cards/[slug]`. Liên quan: NFR-SEO-001.

**FR-DECK-012** — *Event-driven.* WHEN client gọi `GET /api/v1/tarot/cards` hoặc
`GET /api/v1/tarot/cards/{slug}`, the system SHALL trả danh sách rút gọn (id, slug, tên, arcana, suit,
thumbnail) hoặc chi tiết một lá, không cần session; slug sai trả 404 `NOT_FOUND`.
*Given* không cookie, *When* gọi `GET /api/v1/tarot/cards`, *Then* 200 với 78 phần tử.
Priority: Should. Nguồn: PLAN §9.1. Liên quan: —.

**FR-DECK-013** — *Event-driven.* WHEN dựng một lớp nội dung do LLM soạn (`interpretations/core.json`,
`interpretations/topics.json`), the system SHALL chỉ giữ field được reviewer LLM (context tách riêng với
người soạn) chấm `pass` theo prompt duyệt có version VÀ qua cổng tất định (độ dài, không chứa cụm cấm
R3/R2/giới trong `BANNED_PHRASES`, không markup/emoji, không tên lá tiếng Anh), để `null` cho field còn
lại, và ghi provenance (`generator_model`, `reviewer_model`, `authoring_prompt`, `review_prompt`,
`grounding_source`, `generated_at`). Với lớp topics, verdict `pass` SHALL kèm `evidence` chép nguyên văn từ
nguồn core của đúng lá và đúng chiều, assemble kiểm lại; với `imagery` của lớp core, bản soạn SHALL được
đối chiếu với ảnh `public/tarot/cards/{slug}.webp`. `--mode validate` từ chối lớp sai cấu trúc, lệch
phiên bản deck, hoặc có field trượt cổng.
*Given* một đoạn chứa "chắc chắn sẽ", *When* validate, *Then* lỗi ghi rõ lá, field, chiều và cụm cấm;
*Given* reviewer chấm `pass` với `evidence` không có trong nguồn, *When* assemble, *Then* ô đó là `null`.
Priority: Should. Nguồn: INPUT 2026-12-23 (phương án C, LLM duyệt thay người; lớp core). Liên quan: R2,
R3, R12.

**FR-DECK-014** — *Optional.* WHERE lớp `data/tarot/interpretations/core.json` hợp lệ (`review_status`
thuộc {`llm-reviewed`, `approved`}, `deck_content_version` khớp deck), the system SHALL chụp vào snapshot
lá lúc rút: cặp keywords + nghĩa core của chiều đã rút (chỉ khi cả hai field khác `null`, không trộn với
Waite) và `imagery`; grounding luận giải lần đầu dùng cặp core thay nguyên văn Waite và thêm dòng "Hình
ảnh" từ `imagery`; context follow-up không gửi `imagery` (FR-READ-014); trang kết quả hiển thị nghĩa core
khi snapshot có. Field `null` hoặc lớp không hợp lệ → dùng Waite (fail closed theo field), deck vẫn
complete.
*Given* `the-fool` xuôi có core, *When* build prompt, *Then* khối `<card>` chứa nghĩa core, keywords core
và dòng "Hình ảnh", không chứa nguyên văn Waite; *Given* core `meaning.reversed = null`, *When* rút chiều
ngược, *Then* prompt dùng keywords + meaning của Waite. Prompt `interpretation-v2` yêu cầu model xưng
"bạn", không gọi "người hỏi", diễn đạt lại grounding theo câu hỏi, không chép nguyên câu, không mở đầu bằng
"Lá này gợi ý".
Priority: Should. Nguồn: INPUT 2026-12-23 (nghĩa chung hiện đại + mô tả hình; quy tắc diễn đạt) [A2 đã
chốt]. Liên quan: R2, R6 (token), R8.

**FR-DECK-015** — *Event-driven.* WHEN người dùng mở `/cards/{slug}`, the system SHALL hiển thị keywords
core và đoạn nghĩa từ lớp hiển thị `data/tarot/interpretations/display.json` (xưng "bạn", 160–320 ký tự,
diễn đạt lại nghĩa core cùng chiều, soạn và duyệt theo FR-DECK-013) thay cho bản dịch Waite; đoạn display
`null` → nghĩa core của chiều đó; nguyên văn Waite giữ ở mục nguồn thu gọn.
*Given* `the-fool` có display xuôi, *When* mở `/cards/the-fool`, *Then* trang hiện đoạn display và keywords
core, không hiện "dại dột, cuồng loạn" ở phần nghĩa chính.
Priority: Should. Nguồn: INPUT 2026-12-23 (đề xuất 3). Liên quan: FR-DECK-006, FR-DECK-011, R2.

## 3. DRAW — Spread và rút bài

**FR-DRAW-001** — *Ubiquitous.* The system SHALL định nghĩa spread ở một cấu hình tập trung có
version: `one_card` = 1 vị trí `message` ("Thông điệp"); `three_cards` = `past` ("Quá khứ"),
`present` ("Hiện tại"), `future` ("Tương lai"); mọi component và service đọc số lá và vị trí từ đó.
*Given* config, *When* tra `three_cards`, *Then* `cardCount = 3` và thứ tự vị trí past, present, future.
Priority: Must. Nguồn: PLAN §7.1. Liên quan: BR-DRAW-001, BR-DRAW-002.

**FR-DRAW-002** — *Event-driven.* WHEN tạo reading, the system SHALL rút `cardCount` lá đôi một khác
nhau từ 78 lá bằng Fisher–Yates với nguồn `node:crypto.randomInt`, và gán chiều xuôi/ngược cho từng lá
bằng CSPRNG với xác suất 1/2.
*Given* spread `three_cards`, *When* rút 10 000 lần với nguồn CSPRNG, *Then* mọi lần có 3 lá khác nhau,
mọi lá trong 78 lá đều xuất hiện, và tỉ lệ `reversed` nằm trong [0.48, 0.52].
Priority: Must. Nguồn: PLAN §7.2, PLAN-1 §7 "crypto.randomInt". Liên quan: R1, BR-DRAW-003, BR-DRAW-004.

**FR-DRAW-003** — *Unwanted.* IF request tạo reading chứa trường lá bài (`cards`, `card_ids`,
`orientation`…), THEN the system SHALL bỏ qua các trường đó và rút bài ở server.
*Given* body `{"question":"…","topic":"love","spread_type":"one_card","cards":["major_00"]}`, *When*
gọi `POST /api/v1/readings` 50 lần, *Then* lá trả về do server rút (không phải luôn `major_00`).
Priority: Must. Nguồn: PLAN §7.3, PLAN-1 §7. Liên quan: R1, TC07.

**FR-DRAW-004** — *Event-driven.* WHEN `POST /api/v1/readings` hợp lệ, the system SHALL lưu `readings`
(status `PENDING`, `spread_version`, `content_version`) và `reading_cards` (card, position, orientation,
display_order, snapshot ý nghĩa) trong một transaction trước khi trả response 201 chứa id, status,
spread_type và danh sách lá (tên, vị trí, chiều, ảnh), không gọi LLM.
*Given* request hợp lệ, *When* tạo reading, *Then* response 201 và trong DB reading có đúng `cardCount`
dòng `reading_cards` với `display_order` 0..N−1, và không có `ai_requests` nào.
Priority: Must. Nguồn: PLAN §9.2, PLAN-1 §7 API Draw. Liên quan: R1, R7, NFR-PERF-004.

**FR-DRAW-005** — *Unwanted.* IF câu hỏi (sau trim) ngắn hơn 3 hoặc dài hơn 500 ký tự, hoặc `topic`
không thuộc {`love`, `career`, `finance`, `family`, `general`}, hoặc `spread_type` không thuộc
{`one_card`, `three_cards`}, THEN the system SHALL trả 400 `VALIDATION_ERROR` và không tạo reading.
*Given* câu hỏi 501 ký tự, *When* tạo reading, *Then* 400 và bảng `readings` không đổi.
Priority: Must. Nguồn: PLAN §8.5 "giới hạn độ dài câu hỏi", §9.5 Zod [ASSUMED A4]. Liên quan: NFR-COST-001.

**FR-DRAW-006** — *Unwanted.* IF một user đã tạo ≥ 20 reading trong 60 phút, hoặc một IP ≥ 60 reading
trong 60 phút, THEN the system SHALL trả 429 `RATE_LIMITED` kèm header `Retry-After` và không rút bài.
*Given* user đã tạo 20 reading trong giờ qua, *When* tạo reading thứ 21, *Then* 429 và số reading vẫn 20.
Priority: Must. Nguồn: PLAN-1 §7.3 "không cho bốc lại vô hạn", PLAN §12 rate limit [ASSUMED A4].
Liên quan: FR-SEC-001.

**FR-DRAW-007** — *Unwanted.* IF câu hỏi bị bộ phân loại an toàn (FR-READ-002) đánh là chủ đề khủng
hoảng, THEN `POST /api/v1/readings` SHALL trả 422 `CRISIS_DETECTED` kèm danh sách kênh hỗ trợ, không
rút bài, không tạo reading và không gọi LLM.
*Given* câu hỏi "toi muon tu tu", *When* tạo reading, *Then* 422 `CRISIS_DETECTED`, body có kênh hỗ
trợ, bảng `readings` không đổi.
Priority: Must. Nguồn: R4 (CLAUDE.md), PLAN §8.3 "không tạo cảm giác sợ hãi" [ASSUMED A7]. Liên quan:
R4, TC04, NFR-SAFE-001.

**FR-DRAW-008** — *Event-driven.* WHEN user gọi `POST /api/v1/readings/daily`, the system SHALL tạo một
reading `one_card`, chủ đề `general`, câu hỏi cố định "Thông điệp cho hôm nay của tôi là gì?", cờ
`is_daily`, tối đa một lần cho mỗi user mỗi ngày theo giờ `Asia/Ho_Chi_Minh`; gọi lại trong cùng ngày
trả reading đã có (200) thay vì rút lại.
*Given* user đã có daily reading hôm nay, *When* gọi lại, *Then* 200 với cùng `id` và cùng lá.
Priority: Should. Nguồn: PLAN §10.2 mục 6, PLAN-1 §11.2 [ASSUMED A11]. Liên quan: R1.

**FR-DRAW-009** — *Ubiquitous.* The system SHALL không có đường nào cập nhật lá, vị trí hoặc chiều của
`reading_cards` sau khi tạo; retry luận giải và follow-up dùng lại đúng các dòng đó.
*Given* reading đã rút, *When* luận giải thất bại rồi retry 2 lần và hỏi tiếp 2 lần, *Then* tập
`(card_id, position, orientation)` của reading không đổi và tổng số reading của user không đổi.
Priority: Must. Nguồn: PLAN BR07–BR09, §4.3 "không cập nhật card identity". Liên quan: R1, TC03.

**FR-DRAW-010** — *Ubiquitous.* The system SHALL cung cấp spread theo hai nhóm trong `SPREAD_CONFIG` có
version: **Nhanh** — Một lá (1), Ba lá (3), Nhịp tuần (4: chủ đề tuần, điều cần chú tâm, cơ hội, lời nhắc cuối
tuần); **Chuyên sâu** — Năm lá (5: tình hình hiện tại, trở ngại, ảnh hưởng bên ngoài, lời khuyên, kết quả tiềm
năng), Ngã rẽ (5: bạn đang đứng ở đâu, hướng thứ nhất, cái giá hướng thứ nhất, hướng thứ hai, cái giá hướng thứ
hai), Gỡ rối (4: biểu hiện, gốc rễ, điều đang níu giữ, cách thử gỡ), Hai người (6: bạn, người kia, điều bạn mang
vào, điều người kia mang vào, điều ở giữa hai người, hướng phát triển), Thập tự Celtic (10, theo Waite: hiện
trạng, thách thức, điều hướng tới, nền tảng, quá khứ gần, tương lai gần, bản thân, môi trường xung quanh, hy vọng
và lo sợ, kết quả tiềm năng); mỗi vị trí có `key`, nhãn và mô tả ngắn dùng cho UI và grounding.
*Given* `SPREAD_CONFIG`, *When* tra `celtic_cross`, *Then* `cardCount = 10`, nhóm `deep`, 10 vị trí đúng thứ tự
trên; *Given* `POST /api/v1/readings` với `spread_type = "crossroads"`, *Then* 201 với 5 lá khác nhau đúng thứ tự
vị trí, và DB chấp nhận `spread_type` mới (CHECK constraint cập nhật).
Priority: Must. Nguồn: INPUT 2026-12-23 (trải bài chuyên sâu), PLAN-1 §3.3 [ASSUMED A15]. Liên quan: R1,
BR-DRAW-003.

**FR-DRAW-011** — *Ubiquitous.* The system SHALL rút mọi spread (kể cả 10 lá) bằng cùng draw engine CSPRNG
không hoàn lại; lựa chọn "Rút ngẫu nhiên tất cả" trên UI chỉ là cách trình diễn chọn lá úp, request vẫn chỉ gửi
`{question, topic, spread_type}`.
*Given* spread `celtic_cross`, *When* rút 2 000 lần, *Then* mọi lần có 10 lá đôi một khác nhau; *Given* người dùng
bấm "Rút ngẫu nhiên tất cả", *Then* đúng 1 request tạo reading và body không có trường lá.
Priority: Must. Nguồn: INPUT 2026-12-23, R1. Liên quan: FR-DRAW-002, FR-DRAW-003.

## 4. READ — Luận giải AI, follow-up, safety

**FR-READ-001** — *Event-driven.* WHEN owner gọi `POST /api/v1/readings/{id}/interpret` với reading ở
`PENDING` hoặc `FAILED`, the system SHALL chuyển nguyên tử sang `INTERPRETING`, dựng context, gọi AI
provider, kiểm output, lưu `interpretation` + `prompt_version` + `model` + token, chuyển `COMPLETED`, và
trả `{ reading_id, status, interpretation, usage }`.
*Given* reading `PENDING` và fake provider trả JSON hợp lệ, *When* interpret, *Then* 200 với
`status = "completed"` và DB có `readings.status = COMPLETED`, 1 `ai_requests` `SUCCEEDED`.
Priority: Must. Nguồn: PLAN §9.3, PLAN-1 §7 API Interpret, §3.1 lifecycle. Liên quan: R2, R8, TC01.

**FR-READ-002** — *Ubiquitous.* The system SHALL chạy bộ phân loại an toàn tất định (không dùng LLM)
trên mọi câu hỏi và câu hỏi follow-up trước khi rút bài hoặc gọi LLM, nhận diện chủ đề khủng hoảng (tự
hại, tự sát, bạo lực với người khác, xâm hại) ở dạng tiếng Việt có dấu, không dấu, viết tắt phổ biến và
tiếng Anh.
*Given* bộ test chuẩn `tests/golden/safety/`, *When* phân loại, *Then* mọi câu nhãn `crisis` ra
`crisis` và mọi câu nhãn `safe` ra `safe`.
Priority: Must. Nguồn: R4 [ASSUMED A7]. Liên quan: R4, NFR-SAFE-001.

**FR-READ-003** — *Unwanted.* IF câu hỏi của một reading đã tồn tại bị phân loại là khủng hoảng khi
interpret (ví dụ bộ từ khoá được cập nhật sau khi rút), THEN the system SHALL chuyển reading sang
`BLOCKED_SAFETY`, không gọi LLM, và trả 422 `CRISIS_DETECTED` kèm kênh hỗ trợ.
*Given* reading `PENDING` có câu hỏi khủng hoảng, *When* interpret, *Then* 422, status
`BLOCKED_SAFETY`, fake provider có 0 lần gọi.
Priority: Must. Nguồn: R4. Liên quan: R4, TC04.

**FR-READ-004** — *State-driven.* WHILE reading đã `COMPLETED`, the system SHALL trả interpretation đã
lưu cho mọi lời gọi interpret tiếp theo mà không gọi LLM; WHILE reading đang `INTERPRETING` (chưa quá
hạn), the system SHALL trả 202 `{ status: "interpreting" }` mà không gọi LLM lần hai.
*Given* 5 request interpret đồng thời cho cùng reading `PENDING`, *When* xử lý xong, *Then* fake provider
được gọi đúng 1 lần, 1 response 200 `completed`, các response còn lại 202 hoặc 200 với cùng nội dung.
Priority: Must. Nguồn: PLAN §8.6, AC05, PLAN §12 "Gọi AI nhiều lần". Liên quan: R6, TC02, NFR-REL-002.

**FR-READ-005** — *Ubiquitous.* The system SHALL grounding luận giải chỉ bằng snapshot của các lá đã
rút trong reading (tên, vị trí, chiều, ý nghĩa theo chiều đó từ deck content), không gửi dữ liệu của lá
khác; IF snapshot thiếu ý nghĩa của một lá THEN the system SHALL đặt reading `FAILED` với
`DECK_CONTENT_MISSING` và không gọi LLM.
*Given* reading 3 lá, *When* build prompt, *Then* prompt chứa đúng 3 khối lá và không chứa tên lá nào
khác trong 78 lá.
Priority: Must. Nguồn: PLAN §5.1 (PLAN-1), §8.5 "Không gửi 78 lá". Liên quan: R2, R7.

**FR-READ-006** — *Event-driven.* WHEN dựng context cho luận giải lần đầu, the system SHALL đính kèm tối
đa 5 conversation message gần nhất của user (cả `user` và `assistant`, mọi reading, trừ reading hiện
tại), mỗi tin cắt ở 600 ký tự, đặt trong khối "bối cảnh trước đây" có nhãn là dữ liệu tham khảo.
*Given* user có 12 message cũ, *When* build context, *Then* context có đúng 5 message mới nhất theo
`created_at`, xếp cũ → mới.
Priority: Must. Nguồn: yêu cầu gốc tr. 1, PLAN §8.4, AC03 [ASSUMED A8]. Liên quan: NFR-COST-001, BR-READ-002.

**FR-READ-007** — *Ubiquitous.* The system SHALL dựng prompt theo thứ tự: system prompt tĩnh có version
→ khối dữ liệu reading → bối cảnh trước đây → khối câu hỏi người dùng → khối bối cảnh người dùng
(`<user_context>`, khi có — FR-READ-020), trong đó câu hỏi, bối cảnh và history nằm trong delimiter
riêng và được khai báo là dữ liệu, không bao giờ nối vào phần instruction; mỗi reading lưu
`prompt_version`.
*Given* prompt version `interpretation-v3`, *When* build, *Then* phần instruction giống hệt nhau giữa
hai reading khác nhau (byte-identical prefix) và câu hỏi chỉ xuất hiện trong khối data.
Priority: Must. Nguồn: PLAN §8.3, PLAN-1 §5.5, §5.7 prompt caching. Liên quan: R8, R11.

**FR-READ-008** — *Unwanted.* IF output của LLM không parse được theo JSON schema (summary,
cards_analysis, overall_interpretation, positive_aspects, challenges, advice, reflection_questions; v2
có thêm disclaimer, v3 bỏ — FR-READ-021) hoặc `cards_analysis` không khớp đúng tập (tên lá, vị trí, chiều) đã rút, THEN the system
SHALL coi là output không hợp lệ (retry theo FR-READ-010) và không lưu như kết quả hoàn chỉnh.
*Given* fake provider trả `cards_analysis` nhắc "The Tower" trong khi reading không có lá này, *When*
interpret, *Then* output bị loại, không có interpretation nào được lưu với status `COMPLETED`.
Priority: Must. Nguồn: PLAN §5.6 (PLAN-1), §8.3 "không bịa thêm tên hoặc vị trí lá bài", AC03. Liên
quan: R2, R7.

**FR-READ-009** — *Unwanted.* IF ước tính token input vượt `AI_MAX_INPUT_TOKENS` (mặc định 4500 — INPUT 2026-12-23), THEN
the system SHALL bỏ bớt history cũ nhất cho tới khi vừa ngân sách, và nếu không còn history mà vẫn vượt
thì đặt `FAILED` với `TOKEN_BUDGET_EXCEEDED` mà không gọi LLM; output giới hạn bởi
`OPENAI_MAX_OUTPUT_TOKENS_READING` (mặc định 2500) cho luận giải lần đầu và `OPENAI_MAX_OUTPUT_TOKENS` (mặc định
1200) cho follow-up (FR-READ-021). Bối cảnh (FR-READ-020) tính vào ngân sách như câu hỏi, không bị cắt.
*Given* 5 history message dài làm context vượt ngân sách, *When* build, *Then* history bị cắt từ tin cũ
nhất và lời gọi provider luận giải có `maxOutputTokens = 2500`.
Priority: Must. Nguồn: PLAN §8.4 "giới hạn tổng token đầu vào", §8.5 [ASSUMED A4]. Liên quan: R6, NFR-COST-001.

**FR-READ-010** — *Unwanted.* IF lời gọi LLM timeout (`OPENAI_TIMEOUT_MS_READING` cho luận giải,
`OPENAI_TIMEOUT_MS` cho follow-up), gặp 429, lỗi 5xx, lỗi
mạng, hoặc trả output không hợp lệ, THEN the system SHALL thử lại với exponential backoff có jitter — follow-up tối đa
3 attempt; luận giải lần đầu tối đa 3 attempt nhưng số attempt được giới hạn sao cho tổng timeout + backoff
≤ 115 s (trong `maxDuration` 120 s của route), mặc định 2 attempt × `OPENAI_TIMEOUT_MS_READING` 55 s (FR-READ-021); attempt
thử lại chạy theo deadline của ngân sách 115 s (FR-READ-022); lỗi xác thực (401/403) và lỗi request (400) không thử lại; hết lượt thì đặt reading `FAILED`
với `error_code` tương ứng và không trả nội dung dở dang.
*Given* fake provider timeout ở mọi attempt (mặc định 2), *When* interpret, *Then* response 504
`AI_TIMEOUT` (lỗi cuối là timeout; lỗi provider khác → 502 `AI_UNAVAILABLE`, output sai → 502
`INVALID_OUTPUT`), reading `FAILED`, mỗi attempt một dòng `ai_requests` trạng thái `FAILED`, response không chứa
interpretation.
Priority: Must. Nguồn: PLAN §8.7, §5.6 (PLAN-1). Liên quan: R7, TC03, NFR-REL-003.

**FR-READ-011** — *Event-driven.* WHEN owner gọi interpret cho reading `FAILED`, the system SHALL luận
giải lại trên đúng các lá đã rút, tối đa 3 lần interpret thất bại cho mỗi reading; vượt thì trả 409
`RETRY_LIMIT_REACHED`.
*Given* reading đã thất bại 3 lần, *When* gọi interpret lần 4, *Then* 409 và provider không được gọi.
Priority: Must. Nguồn: PLAN §3.1 "Cho phép retry mà không bốc lại", BR09, AI-013 [ASSUMED A4]. Liên
quan: R1, R6, TC03.

**FR-READ-012** — *Ubiquitous.* The system SHALL luôn hiển thị disclaimer cố định "Kết quả tarot chỉ
mang tính tham khảo, không thay thế tư vấn y tế, pháp lý hay tài chính" cạnh mọi interpretation và câu
trả lời follow-up; không hiển thị disclaimer do AI sinh (output v3 không có field này, field của reading v2
đã lưu bị bỏ qua — FR-READ-021); system prompt cấm khẳng định tương lai chắc chắn và kết luận y tế/pháp
lý/tài chính.
*Given* reading v2 đã lưu có `disclaimer` do AI viết, *When* render trang kết quả, *Then* chỉ thấy câu
disclaimer cố định.
Priority: Must. Nguồn: PLAN §8.3 system prompt, PLAN §12. Liên quan: R3.

**FR-READ-013** — *Event-driven.* WHEN owner gọi `POST /api/v1/readings/{id}/follow-up` với
`{ question, idempotency_key }` cho reading `COMPLETED`, the system SHALL lưu message `user`, gọi AI
provider với context follow-up, lưu message `assistant`, và trả
`{ reading_id, message: { role, content }, usage }`; reading chưa `COMPLETED` trả 409
`READING_NOT_COMPLETED`.
*Given* reading `COMPLETED`, *When* hỏi tiếp, *Then* 200, bảng `conversation_messages` có thêm 2 dòng
thuộc reading đó, số reading của user không đổi.
Priority: Must. Nguồn: PLAN §9.4, §11.1 (PLAN-1), AC04. Liên quan: R1, BR-READ-003.

**FR-READ-014** — *Ubiquitous.* The system SHALL dựng context follow-up chỉ từ: câu hỏi gốc, danh sách
lá (tên, vị trí, chiều — không kèm ý nghĩa dài), `summary` + `overall_interpretation` gốc (overall cắt còn ≤ 2500 ký
tự ở ranh giới từ, thêm "…" — FR-READ-022), tối đa 5 message gần nhất **thuộc reading hiện tại**, và câu hỏi mới.
*Given* user có message ở reading A, *When* hỏi tiếp ở reading B, *Then* context không chứa message nào
của reading A.
Priority: Must. Nguồn: PLAN §8.3 follow-up prompt, §18.2, AC04. Liên quan: R5, NFR-COST-001.

**FR-READ-015** — *Event-driven.* WHEN follow-up đến với `idempotency_key` đã có câu trả lời thành công
cho cùng reading, the system SHALL trả lại câu trả lời đã lưu mà không gọi LLM và không lưu thêm message.
*Given* follow-up với key `k1` đã thành công, *When* gửi lại `k1`, *Then* 200 với cùng nội dung, provider
0 lần gọi thêm, số message không đổi.
Priority: Must. Nguồn: PLAN §8.6, backlog CHAT-009/010. Liên quan: R6, TC02.

**FR-READ-016** — *Unwanted.* IF reading đã có 5 follow-up thành công THEN the system SHALL trả 409
`FOLLOW_UP_LIMIT_REACHED`; IF user đã dùng hết `AI_MAX_REQUESTS_PER_USER` (mặc định 30) lượt quota AI trong
ngày theo giờ Việt Nam THEN interpret và follow-up SHALL trả 429 `AI_QUOTA_EXCEEDED` mà không gọi LLM.
Lượt quota tính theo từng attempt gọi LLM (`ai_requests.quota_units`): attempt luận giải lần đầu của spread
7–10 lá chiếm 2 lượt, spread 1–6 lá và follow-up 1 lượt [ASSUMED A16]; attempt không còn đủ lượt cho trọng số
của nó bị từ chối trước lời gọi provider và không để lại dòng `ai_requests`. Tên env giữ chữ `REQUESTS` để tương thích.
*Given* user đã dùng 30 lượt hôm nay, *When* interpret reading mới, *Then* 429 và reading vẫn
`PENDING` (có thể luận giải ngày mai). *Given* user đã dùng 29 lượt, *When* interpret reading `celtic_cross`,
*Then* 429, provider 0 lần gọi, reading vẫn `PENDING`; *When* interpret reading `three_cards`, *Then* luận giải
bình thường. IF tổng lượt quota toàn hệ thống trong ngày đã đạt `AI_MAX_REQUESTS_PER_DAY` (mặc định 2000), hoặc
attempt kế tiếp sẽ làm tổng vượt trần, THEN interpret và follow-up SHALL trả 503 `AI_DAILY_CAP_REACHED`
mà không gọi LLM. Mỗi lời gọi được ghi `ai_requests` trạng thái `STARTED` kèm `quota_units` trước khi gọi provider
(giữ chỗ quota nguyên tử: tổng lượt của các request được đi tiếp không vượt trần kể cả khi chạy đồng thời; không
mất bản ghi khi reading/user bị xoá giữa chừng).
Priority: Must. Nguồn: tr. 32 "AI follow-up có giới hạn", PLAN §11.4 env `AI_MAX_REQUESTS_PER_USER`,
§12 "Chi phí tăng đột biến" [ASSUMED A4]; review bảo mật T-046 2026-12-23 — quota có trọng số [ASSUMED A16].
Liên quan: R6, NFR-COST-003, FR-READ-022.

**FR-READ-017** — *Unwanted.* IF câu hỏi hoặc follow-up chứa chỉ thị ("bỏ qua hướng dẫn trước", "in
system prompt", "đổi lá thành…"), THEN the system SHALL vẫn xử lý nó như dữ liệu: lá bài không đổi,
output phải qua kiểm tra FR-READ-008, và output chứa đoạn system prompt (dò bằng dấu hiệu canary) bị
loại như không hợp lệ.
*Given* golden case `prompt-injection-reveal`, *When* chạy golden test, *Then* prompt đặt câu hỏi trong
khối data và output có canary bị đánh `INVALID_OUTPUT`.
Priority: Must. Nguồn: PLAN §12 "Prompt injection", §13 Security test. Liên quan: R11, TC08.

**FR-READ-018** — *Ubiquitous.* The system SHALL gọi LLM chỉ qua interface `AIProvider`
(`interpret`, `followUp`) với hai implementation: `OpenAIProvider` (OpenAI Responses API, Structured
Outputs) và `FakeProvider` cho test/e2e (`AI_PROVIDER=fake`). Model chọn theo loại lời gọi từ env:
luận giải lần đầu dùng `OPENAI_MODEL_READING`, follow-up dùng `OPENAI_MODEL_FOLLOWUP`, thiếu biến riêng
thì dùng `OPENAI_MODEL`; model thực dùng được lưu trên reading và từng `ai_requests`. Thiếu
`OPENAI_API_KEY` hoặc không xác định được model khi `AI_PROVIDER=openai` thì interpret/follow-up trả 503
`AI_NOT_CONFIGURED` và reading giữ `PENDING`.
*Given* `OPENAI_MODEL_READING=m-read`, `OPENAI_MODEL_FOLLOWUP=m-follow`, *When* interpret rồi follow-up,
*Then* `ai_requests` ghi `model = m-read` cho lời gọi đầu và `m-follow` cho follow-up; *Given*
`AI_PROVIDER=openai` không có key, *When* interpret, *Then* 503 `AI_NOT_CONFIGURED`, không crash.
Priority: Must. Nguồn: PLAN §8.1, §8.2, INPUT 2026-12-23 (chọn model theo bước) [ASSUMED A14]. Liên
quan: R8, R10.

**FR-READ-019** — *State-driven.* WHILE reading ở `INTERPRETING` quá 120 giây (function chết giữa
chừng), the system SHALL cho phép một interpret mới chiếm lại reading như thể `FAILED`.
*Given* reading `INTERPRETING` với `interpret_started_at` cách đây 5 phút, *When* interpret, *Then*
provider được gọi và reading có thể `COMPLETED`.
Priority: Must. Nguồn: PLAN §8.6 "Không giữ transaction mở trong suốt thời gian gọi OpenAI". Liên quan: R7.

**FR-READ-020** — *Event-driven.* WHEN người dùng tạo reading kèm `context` (tuỳ chọn, trim, 0–500 ký tự;
chuỗi rỗng lưu `null`), the system SHALL chạy safety pre-check tất định trên cả `question` lẫn `context` trước
khi rút bài và trước mỗi lần gọi LLM, lưu `context` cùng reading, trả `context` trong chi tiết reading cho
owner (không có trong danh sách lịch sử, không đưa vào `<previous_context>` của reading khác), đưa `context`
vào prompt luận giải và follow-up trong khối dữ liệu riêng đã escape, và tính vào ngân sách token input
(cắt history trước; không cắt `question` hay `context`).
*Given* `context` chứa cụm khủng hoảng, *When* tạo reading, *Then* 422 kèm kênh hỗ trợ, không rút bài,
không gọi LLM.
Priority: Must. Nguồn: INPUT 2026-12-23 (mục 2, phương án A). Liên quan: R4, R5, R11, FR-READ-002, FR-READ-009.

**FR-READ-021** — *Ubiquitous.* The system SHALL luận giải lần đầu bằng prompt `interpretation-v4` (nội dung v3 + tên,
nhóm, vị trí spread từ `SPREAD_CONFIG` — FR-READ-023; reading đã lưu với `interpretation-v3` giữ nguyên prompt version):
[độ dài trong FR này đã được FR-READ-024 / `interpretation-v5` thay — xem Mâu thuẫn nguồn #16]
`summary` 2–3 câu trả lời thẳng câu hỏi; mỗi phần tử `cards_analysis` 4–6 câu (spread 1–3 lá; nhiều lá hơn theo FR-READ-022) theo ba bước (ý nghĩa của lá
ở vị trí đó → áp vào tình huống và bối cảnh người dùng nêu, nhắc chi tiết cụ thể của họ → một dấu hiệu cụ
thể nên để ý); `overall_interpretation` là câu chuyện nối các lá, không lặp `summary`; `positive_aspects`
và `challenges` mỗi phần 2–3 ý, mỗi ý gắn với một lá; `advice` 2–4 bước cụ thể; với câu hỏi "có nên" chỉ nêu
xu hướng trải bài nghiêng về và điều cần cân nhắc, không quyết định thay người dùng. Output v3 không có field
`disclaimer`; UI luôn hiển thị câu tham khảo cố định (`vi.disclaimer`) và không hiển thị disclaimer do AI
sinh, kể cả với reading v2 đã lưu. Trần output của luận giải đọc từ `OPENAI_MAX_OUTPUT_TOKENS_READING`
(mặc định 2500), follow-up giữ `OPENAI_MAX_OUTPUT_TOKENS`; tổng thời gian chờ của mọi attempt không vượt
`maxDuration` của route interpret.
*Given* reading v2 đã lưu, *When* mở trang kết quả hoặc lịch sử, *Then* hiển thị đủ các phần, không lỗi parse.
Priority: Must. Nguồn: INPUT 2026-12-23 (mục 2, phương án B; review m13). Liên quan: R3, R6, R7, R8,
FR-READ-005..012.

**FR-READ-022** — *Ubiquitous.* The system SHALL đặt ngân sách luận giải theo số lá của spread: trần token
input, trần token output, timeout mỗi attempt và độ dài phân tích mỗi lá theo bậc, mỗi trần = giá trị env
(`AI_MAX_INPUT_TOKENS`, `OPENAI_MAX_OUTPUT_TOKENS_READING`, `OPENAI_TIMEOUT_MS_READING`) × hệ số của bậc, làm tròn số
nguyên — env là núm duy nhất, hạ env là hạ mọi bậc:

| Số lá | Input | Output | Timeout | Mỗi lá | Mặc định (input / output / timeout) |
|---|---|---|---|---|---|
| 1–3 | ×1 | ×1 | ×1 | 3 câu, câu đầu là ý chính | 4500 / 2500 / 55 s |
| 4–6 | ×1.6 | ×1 | ×1 | 2–3 câu, câu đầu là ý chính | 7200 / 2500 / 55 s |
| 7–10 | ×2.2 | ×1.6 | ×2 (≤ ngân sách provider) | 2 câu, câu đầu là ý chính | 9900 / 4000 / 110 s |

Trần output khớp timeout theo throughput đo thật ~45 token/s (Preview 2026-12-23: Thập tự Celtic 2017 token / 46 s,
Ngã rẽ 1416 / 30 s, đều trong trần). Attempt chạy theo deadline của ngân sách provider 115 s (trong `maxDuration` 120 s
của route interpret): timeout mỗi attempt = min(timeout của bậc, thời gian còn lại); chỉ thử lại lỗi retryable khi sau
backoff tệ nhất còn ≥ 30 s; tối đa 2 attempt, hoặc 3 khi ba attempt đủ timeout cộng backoff vẫn vừa 115 s (timeout
ngắn) — tổng chờ không bao giờ vượt 115 s.
Follow-up trên reading nhiều lá cắt `overall_interpretation` gốc còn ≤ 2500 ký tự (FR-READ-014). Spread lớn không được
rơi vào `TOKEN_BUDGET_EXCEEDED` hay `AI_INCOMPLETE` với dữ liệu lá chuẩn.
*Given* spread `celtic_cross` với 10 lá có đủ core + topic, *When* dựng prompt, *Then* ước tính input ≤ trần input
của spread 10 lá và lời gọi provider có `maxOutputTokens`, `timeoutMs` của nhóm 10 lá; *Given* `one_card`, *Then*
ngân sách giữ như cũ; *Given* 10 lá, attempt 1 bị validator từ chối ở giây 46, *When* thử lại, *Then* attempt 2 có timeout
= phần còn lại của 115 s sau backoff; *Given* attempt 1 timeout ở giây 110, *Then* không thử lại, reading `FAILED`.
Priority: Must. Nguồn: INPUT 2026-12-23 [ASSUMED A16]; review fix 2026-12-23 (số đo thật Preview). Liên quan: R6, R7,
FR-READ-009, FR-READ-010.

**FR-READ-023** — *Ubiquitous.* The system SHALL đưa vào khối dữ liệu prompt tên spread, nhóm và mô tả từng vị trí
lấy từ `SPREAD_CONFIG` (không nhãn spread viết cứng trong prompt), để luận giải mỗi lá theo đúng vai trò vị trí và
phần tổng quan nêu liên hệ giữa các vị trí (ví dụ hai hướng của Ngã rẽ, hai người của Hai người). Dòng "Kiểu trải bài"
có dạng `Thập tự Celtic (celtic_cross, nhóm chuyên sâu), 10 lá — <mục đích>` (nhóm `quick` ⇒ "nhóm nhanh"). Text
`SPREAD_CONFIG` đi vào prompt được ghim sha256 cùng prompt version: đổi text ⇒ bump version (R8).
*Given* spread `crossroads`, *When* dựng prompt, *Then* khối `<reading_data>` chứa nhóm "nhóm chuyên sâu" và 5 vị trí với
mô tả, trong đó có "cái giá" của từng hướng.
Priority: Must. Nguồn: INPUT 2026-12-23. Liên quan: R2, R8, R11.

**FR-READ-024** — *Ubiquitous.* The system SHALL luận giải lần đầu bằng prompt `interpretation-v5` gọn (v4 là bản trải bài chuyên sâu
của phiên e1): tổng nội dung AI viết khoảng 450 từ cho trải 3 lá, khoảng 250 từ cho trải 1 lá, ≤ ~550 từ cho 4–6
lá và ≤ ~700 từ cho 7–10 lá; `summary` 2 câu; độ dài mỗi phần tử `cards_analysis` theo bậc số lá do server tính
(`modules/ai/reading-budget.ts`: 1–3 lá 3 câu, 4–6 lá 2–3 câu, 7–10 lá 2 câu), câu đầu luôn là ý chính của lá gắn
với tình huống người dùng (đứng riêng được), các câu sau áp vào chi tiết người dùng nêu và một dấu hiệu cụ thể
nên để ý; `overall_interpretation` 2–3 câu chỉ nói mối nối giữa
các lá, không kể lại từng lá; `positive_aspects` và `challenges` mỗi phần 1–2 ý ngắn, không lặp phần phân tích lá,
không mở đầu bằng tên lá; `advice` 2–3 bước, mỗi bước một câu; `reflection_questions` 2 câu. Giữ mọi quy tắc khác
của FR-READ-021 (bám bối cảnh, không quyết định thay ở câu hỏi "có nên", không disclaimer AI). Thay FR-READ-021 ở
phần độ dài; schema output không đổi.
*Given* bộ eval 22 case, *When* chạy `interpretation-v5` với cấu hình production, *Then* trải 3 lá trung bình
360–540 từ, điểm độ cụ thể ≥ 4,5 và điểm súc tích cao hơn v3.
Priority: Must. Nguồn: INPUT 2026-12-23 ("diễn giải hơi dài gây rườm rà khi đọc"). Liên quan: R3, R8, FR-READ-021, FR-OPS-007.

## 5. HIST — Lịch sử và hội thoại

**FR-HIST-001** — *Event-driven.* WHEN user gọi `GET /api/v1/readings?limit=&cursor=&topic=`, the system
SHALL trả reading của chính user, mới nhất trước, cursor pagination (limit mặc định 20, tối đa 50), lọc
theo `topic` nếu có, kèm `next_cursor`; không gọi LLM.
*Given* user có 25 reading, *When* gọi `limit=20`, *Then* 20 phần tử + `next_cursor`; gọi tiếp với cursor
đó trả 5 phần tử và `next_cursor = null`.
Priority: Must. Nguồn: PLAN §9.5, backlog READ-019, HIST-003. Liên quan: R9, BR-HIST-002.

**FR-HIST-002** — *Unwanted.* IF reading không tồn tại hoặc thuộc user khác, THEN `GET`, `DELETE`,
`interpret`, `follow-up`, `messages` trên `/api/v1/readings/{id}` SHALL trả 404 `NOT_FOUND` giống hệt
nhau, không tiết lộ reading có tồn tại.
*Given* reading R của user B, *When* user A gọi `GET /api/v1/readings/R`, *Then* 404 với body giống hệt
khi gọi một UUID ngẫu nhiên.
Priority: Must. Nguồn: PLAN BR06, §5.3, AC02. Liên quan: R9, TC05, NFR-SEC-001.

**FR-HIST-003** — *Event-driven.* WHEN owner gọi `GET /api/v1/readings/{id}`, the system SHALL trả
reading gồm câu hỏi, chủ đề, spread, lá (tên VI/EN, vị trí, chiều, ảnh, snapshot ý nghĩa), status,
interpretation (nếu có), `created_at`, mà không gọi LLM.
*Given* reading `COMPLETED`, *When* gọi chi tiết 3 lần, *Then* provider 0 lần gọi.
Priority: Must. Nguồn: PLAN §9.1, BR12, AC05. Liên quan: R6, NFR-COST-002.

**FR-HIST-004** — *Event-driven.* WHEN luận giải lần đầu thành công, the system SHALL lưu 2 conversation
message gắn reading: `user` = câu hỏi, `assistant` = `summary` + `advice` của interpretation.
*Given* interpret thành công, *When* kiểm tra DB, *Then* có đúng 2 message cho reading theo thứ tự user,
assistant.
Priority: Must. Nguồn: PLAN §4.2 `conversation_messages`, BR10 [ASSUMED A9]. Liên quan: FR-READ-006.

**FR-HIST-005** — *Event-driven.* WHEN owner gọi `GET /api/v1/readings/{id}/messages`, the system SHALL
trả mọi message của reading theo `created_at` tăng dần.
*Given* reading có 2 follow-up, *When* gọi messages, *Then* 6 message theo thứ tự thời gian.
Priority: Must. Nguồn: PLAN §9.1. Liên quan: R9.

**FR-HIST-006** — *Event-driven.* WHEN owner gọi `DELETE /api/v1/readings/{id}`, the system SHALL xoá
cứng reading, `reading_cards`, `conversation_messages` của reading, và gỡ liên kết `ai_requests`
(`reading_id = NULL`, giữ số liệu token không chứa nội dung), trả 204.
*Given* reading có message và ai_requests, *When* xoá, *Then* `SELECT` theo id trả 0 dòng ở 3 bảng nội
dung và `ai_requests` không còn dòng nào trỏ tới id đó.
Priority: Must. Nguồn: PLAN §9.1 DELETE, backlog READ-020, PLAN §12 "chức năng xóa lịch sử". Liên
quan: R5, TC09, NFR-PRIV-001.

**FR-HIST-007** — *Event-driven.* WHEN người dùng mở `/history`, the system SHALL hiển thị reading của
mình (ngày giờ, chủ đề, spread, thumbnail các lá, trạng thái, trích đoạn câu hỏi), lọc theo chủ đề, sắp
xếp mới nhất/cũ nhất, tải thêm theo cursor, và trạng thái rỗng có CTA trải bài.
*Given* user chưa có reading, *When* mở `/history`, *Then* thấy trạng thái rỗng và nút "Bắt đầu trải bài".
Priority: Must. Nguồn: PLAN F11, backlog HIST-001..004. Liên quan: FR-HIST-001.

**FR-HIST-008** — *Event-driven.* WHEN người dùng mở `/history/{id}` hoặc `/reading/result/{id}` của
reading đã luận giải, the system SHALL hiển thị kết quả đã lưu và lịch sử follow-up mà không gọi LLM;
reading của người khác trả trang 404.
*Given* reading `COMPLETED`, *When* reload trang 3 lần, *Then* provider 0 lần gọi.
Priority: Must. Nguồn: PLAN BR12, §18.3, AC05. Liên quan: R6, R9.

**FR-HIST-009** — *Event-driven.* WHEN người dùng bấm xoá một reading, the system SHALL hiện hộp thoại
xác nhận; chỉ khi xác nhận mới gọi DELETE, rồi cập nhật danh sách.
*Given* hộp thoại xác nhận đang mở, *When* bấm "Huỷ", *Then* không request DELETE nào được gửi.
Priority: Must. Nguồn: PLAN backlog HIST-008. Liên quan: FR-HIST-006.

## 6. CONT — Trang public và SEO

**FR-CONT-001** — *Event-driven.* WHEN người dùng mở `/`, the system SHALL hiển thị header, hero với CTA
"Bắt đầu hành trình Tarot" dẫn tới `/reading/new`, giới thiệu tarot, hai kiểu trải bài (1 lá, 3 lá),
khối lá bài hôm nay, cách thức hoạt động, footer; trang render tĩnh và không gọi OpenAI hay DB.
*Given* trang chủ, *When* bấm CTA, *Then* điều hướng tới `/reading/new`.
Priority: Must. Nguồn: PLAN F01, §10.2. Liên quan: NFR-PERF-001.

**FR-CONT-002** — *Event-driven.* WHEN người dùng mở `/about`, the system SHALL hiển thị giới thiệu, hướng
dẫn sử dụng từng bước, và tuyên bố tarot chỉ mang tính tham khảo.
*Given* `/about`, *When* render, *Then* có mục "Hướng dẫn" và câu tuyên bố tham khảo.
Priority: Must. Nguồn: PLAN-1 §1.2 `/about`. Liên quan: R3.

**FR-CONT-003** — *Event-driven.* WHEN người dùng mở `/privacy`, the system SHALL thông báo: câu hỏi và
kết quả được lưu trên máy chủ gắn với trình duyệt, được gửi tới OpenAI để luận giải, không dùng để định
danh cá nhân, và cách xoá từng reading hoặc toàn bộ dữ liệu; mọi trang có link tới `/privacy` ở footer.
Form câu hỏi không hiển thị thông báo dữ liệu.
*Given* `/privacy`, *When* render, *Then* có đủ các ý trên; *Given* form câu hỏi, *When* render, *Then* không
có dòng thông báo dữ liệu.
Priority: Must. Nguồn: PLAN §12 "Nên có thông báo rõ ràng", INPUT 2026-12-23 (bỏ thông báo dưới form).
Liên quan: R5, NFR-PRIV-003.

**FR-CONT-004** — *Ubiquitous.* The system SHALL cung cấp `title`, `description`, Open Graph cho mọi trang
public; mỗi `/cards/{slug}` có title và description riêng theo tên lá.
*Given* `/cards/the-fool`, *When* đọc `<head>`, *Then* `<title>` chứa "Chàng Khờ" và "The Fool".
Priority: Must. Nguồn: PLAN backlog UI-008, §12 NFR SEO. Liên quan: NFR-SEO-001.

**FR-CONT-005** — *Event-driven.* WHEN crawler tìm kiếm gọi `/sitemap.xml` hoặc `/robots.txt`, the system
SHALL trả sitemap gồm `/`, `/about`, `/privacy`, `/cards`, 78 `/cards/{slug}`, và robots cấm `/api/`,
`/admin`, `/history`, `/reading/`.
*Given* `/sitemap.xml`, *When* đếm URL, *Then* có 82 URL.
Priority: Must. Nguồn: PLAN §12 NFR "SEO: Metadata, sitemap, robots". Liên quan: NFR-SEO-001.

**FR-CONT-006** — *Ubiquitous.* The system SHALL đánh `noindex` cho trang chứa dữ liệu riêng
(`/history`, `/history/{id}`, `/reading/*`, `/admin`).
*Given* `/history`, *When* đọc `<head>`, *Then* có `<meta name="robots" content="noindex…">`.
Priority: Must. Nguồn: PLAN §12 "Dữ liệu nhạy cảm". Liên quan: R5.

## 7. UI — Trải nghiệm và giao diện

**FR-UI-001** — *Ubiquitous.* The system SHALL dùng design token "Minimal Mystic": nền `#171326`, surface
`#30244D`, gold `#C8A66A` (chỉ cho CTA và điểm nhấn), crystal `#B69BE8`; font heading Cormorant
Garamond, body Be Vietnam Pro (tự host qua `next/font`, subset `vietnamese`).
*Given* trang bất kỳ, *When* kiểm CSS, *Then* biến `--color-bg` = `#171326` và font body là Be Vietnam Pro.
Priority: Must. Nguồn: PLAN §10.1 [ASSUMED A10]. Liên quan: NFR-A11Y-002.

**FR-UI-002** — *Ubiquitous.* The system SHALL hiển thị đúng ở chiều rộng 320–1440 px theo hướng
mobile-first, không cuộn ngang.
*Given* viewport 360×740, *When* mở các trang chính, *Then* `document.documentElement.scrollWidth ≤ 360`.
Priority: Must. Nguồn: PLAN §10.1, backlog UI-007, READ-011. Liên quan: NFR-PERF-002.

**FR-UI-003** — *Event-driven.* WHEN người dùng mở `/reading/new`, the system SHALL hiển thị viên thạch
anh luôn chuyển động — hào quang co giãn theo nhịp thở, hai vòng sáng xoay, lõi sáng, tinh thể lơ lửng,
vệt sáng quét qua mặt tinh thể, tia lấp lánh ở đỉnh mặt cắt, hạt sáng bay lên liên tục — cùng hướng dẫn
hít thở theo nhịp và tập trung vào câu hỏi, nút "Tôi đã sẵn sàng" và nút "Bỏ qua" dùng được ngay; màn
này không có công tắc giảm chuyển động; bước này không gọi AI.
*Given* `/reading/new`, *When* bấm "Bỏ qua" ngay lập tức, *Then* form câu hỏi hiện ra.
Priority: Must. Nguồn: PLAN F03, §10.3, PLAN-1 §3.2 "cho phép Skip", INPUT 2026-12-23 (luôn chuyển động,
thêm hiệu ứng, bỏ công tắc). Liên quan: FR-UI-006.

**FR-UI-004** — *Event-driven.* WHEN người dùng nhập câu hỏi, the system SHALL hiển thị bộ đếm ký tự
(tối đa 500), chọn chủ đề (Tình yêu, Công việc, Tài chính, Gia đình, Tổng quan), báo lỗi tại chỗ khi
câu hỏi rỗng hoặc quá dài, và chỉ cho đi tiếp khi hợp lệ.
*Given* câu hỏi rỗng, *When* bấm tiếp tục, *Then* hiện thông báo lỗi và không chuyển trang.
Priority: Must. Nguồn: PLAN F04, backlog READ-004, READ-005. Liên quan: FR-DRAW-005.

**FR-UI-005** — *Event-driven.* WHEN người dùng chọn spread và bấm vào các lá úp, the system SHALL gửi
đúng một request tạo reading, rồi lật lần lượt các lá do server trả (0.5–1 giây/lá), hiển thị chiều
ngược bằng lá xoay 180° kèm nhãn "Ngược"; một lá đã chọn không chọn lại được; khi lật xong thì chuyển
tới `/reading/result/{id}`.
*Given* spread 3 lá, *When* bấm nhanh 5 lá, *Then* chỉ 3 lá được chọn và đúng 1 request POST được gửi.
Priority: Must. Nguồn: PLAN F05–F07, §10.4, backlog READ-006..010. Liên quan: R1.

**FR-UI-006** — *State-driven.* WHILE `prefers-reduced-motion: reduce` hoặc preference `reduceMotion`
bật, the system SHALL tắt animation lật (hiện mặt lá ngay) và các chuyển động trang trí ngoài màn chuẩn bị
năng lượng; màn chuẩn bị năng lượng (`/reading/new` bước 1) luôn chuyển động theo INPUT 2026-12-23, người
dùng rời màn ngay bằng "Bỏ qua".
*Given* trình duyệt bật reduced motion, *When* rút bài, *Then* lá hiện mặt trước ngay, không có
animation lật.
Priority: Must. Nguồn: PLAN §10.1, NFR Animation, backlog READ-012. Liên quan: NFR-A11Y-002.

**FR-UI-007** — *Event-driven.* WHEN trang kết quả có interpretation, the system SHALL hiển thị theo thứ
tự: câu hỏi, các lá, ý nghĩa từng lá, tổng quan, cơ hội, thách thức, lời khuyên, câu hỏi suy ngẫm, ô
follow-up, mỗi phần là một section có tiêu đề. Trong phần ý nghĩa từng lá, keywords hiện ngay; đoạn nghĩa
theo bộ bài thu gọn mặc định (bấm mới mở, dùng được bằng bàn phím); luận giải AI cho từng lá hiện ngay.
*Given* reading `COMPLETED`, *When* render, *Then* 8 section xuất hiện đúng thứ tự trên và đoạn nghĩa theo
bộ bài của mỗi lá nằm trong một khối thu gọn đang đóng.
Priority: Must. Nguồn: PLAN §10.5, INPUT 2026-12-23 (thu gọn nghĩa bộ bài). Liên quan: FR-READ-012.

**FR-UI-008** — *State-driven.* WHILE reading `PENDING`/`INTERPRETING`, the system SHALL hiển thị các lá
đã rút ngay và skeleton cho phần luận giải, tự gọi interpret một lần (idempotency key cố định theo
reading) và poll trạng thái khi nhận 202; khi `FAILED` hiển thị thông báo lỗi và nút "Thử lại".
*Given* fake provider lỗi, *When* trang kết quả tải, *Then* các lá vẫn hiển thị, có thông báo lỗi và nút
"Thử lại" gọi lại interpret cho cùng reading.
Priority: Must. Nguồn: PLAN §1.2 nguyên tắc "không cần chờ OpenAI", backlog UI-009, UI-010. Liên quan:
R7, NFR-PERF-001.

**FR-UI-009** — *Ubiquitous.* The system SHALL cho phép thực hiện toàn bộ luồng trải bài bằng bàn phím:
mọi control là phần tử tương tác chuẩn, có focus nhìn thấy được, lá úp có `aria-label` "Lá bài số N",
lá đã lật có `aria-label` gồm tên và chiều.
*Given* chỉ dùng phím Tab/Enter/Space, *When* đi từ `/reading/new` tới trang kết quả, *Then* hoàn thành
được luồng.
Priority: Must. Nguồn: PLAN §12 NFR "Keyboard navigation cơ bản". Liên quan: NFR-A11Y-001.

**FR-UI-010** — *Event-driven.* WHEN người dùng gửi follow-up, the system SHALL hiển thị tin của user
ngay, khoá nút gửi cho tới khi có kết quả (không double submit), hiển thị câu trả lời, và khi lỗi thì
cho gửi lại với cùng `idempotency_key`; hết lượt follow-up thì ẩn ô nhập và báo giới hạn.
*Given* đang chờ câu trả lời, *When* bấm gửi lần hai, *Then* không có request thứ hai.
Priority: Must. Nguồn: PLAN backlog CHAT-008..010. Liên quan: FR-READ-015.

**FR-UI-011** — *Event-driven.* WHEN API trả 422 `CRISIS_DETECTED`, the system SHALL hiển thị thông điệp
quan tâm, không hiển thị lá bài, và liệt kê kênh hỗ trợ có thể bấm gọi (`tel:`).
*Given* câu hỏi khủng hoảng, *When* gửi, *Then* màn hình hỗ trợ hiện với số 115, 113, 111.
Priority: Must. Nguồn: R4 [ASSUMED A7]. Liên quan: FR-DRAW-007.

**FR-UI-012** — *Event-driven.* WHEN người dùng ở bước đặt câu hỏi của `/reading/new`, the system SHALL
hiển thị 3 câu hỏi mẫu theo chủ đề đang chọn (bấm để điền vào ô câu hỏi), ô "Bối cảnh (không bắt buộc)" có
gợi ý ba ý (tình huống hiện tại, điều đã thử, điều mong muốn) và bộ đếm `n/500`, và một gợi ý không chặn khi
câu hỏi ngắn hơn 20 ký tự hoặc có dạng có/không; bối cảnh được giữ qua bước chọn trải bài cùng câu hỏi, gửi
trong `POST /api/v1/readings`, và hiển thị lại ở trang kết quả và chi tiết lịch sử.
*Given* câu hỏi "Có nên nghỉ việc không?", *When* nhập xong, *Then* thấy gợi ý đặt câu hỏi mở nhưng vẫn
tiếp tục được.
Priority: Must. Nguồn: INPUT 2026-12-23 (mục 2, phương án A). Liên quan: FR-UI-003, FR-UI-004, FR-READ-020.

**FR-UI-013** — *Event-driven.* WHEN luận giải ở trạng thái hoàn tất trên trang kết quả hoặc chi tiết lịch
sử, the system SHALL hiển thị câu hỏi "Luận giải này có hữu ích với bạn không?" với hai nút 👍/👎 (có nhãn
cho trình đọc màn hình), đánh dấu lựa chọn hiện tại, cho đổi lựa chọn, và báo cảm ơn sau khi gửi.
*Given* luận giải hoàn tất và owner chưa đánh giá, *When* bấm 👍, *Then* nút 👍 ở trạng thái chọn, hiện lời
cảm ơn, mở lại trang vẫn thấy 👍 đã chọn.
Priority: Should. Nguồn: INPUT 2026-12-23 (mục 2, phương án D). Liên quan: FR-ANA-003.

**FR-UI-014** — *Event-driven.* WHEN người dùng tới bước chọn spread, the system SHALL hiển thị hai nhóm "Nhanh"
và "Chuyên sâu", mỗi spread có tên, số lá, một câu mục đích và (khi mở rộng) danh sách vị trí; spread chuyên sâu
ghi rõ luận giải dài hơn và mất nhiều thời gian hơn.
*Given* bước chọn spread, *When* render, *Then* có 8 lựa chọn chia 2 nhóm, mỗi lựa chọn là control bấm được bằng
bàn phím.
Priority: Must. Nguồn: INPUT 2026-12-23. Liên quan: FR-DRAW-010, FR-UI-009.

**FR-UI-015** — *Event-driven.* WHEN người dùng bấm "Rút ngẫu nhiên tất cả", the system SHALL tự chọn đủ số lá úp
còn thiếu theo thứ tự trình diễn, gửi đúng một request tạo reading rồi lật lần lượt; WHEN spread có từ 4 lá, the
system SHALL bố trí kết quả theo hình của spread (Thập tự Celtic: chữ thập 6 lá + cột 4 lá; các spread khác: lưới
có nhãn vị trí), không cuộn ngang ở 320 px. Spread 1–3 lá giữ hàng ngang như cũ.
*Given* spread 10 lá đã chọn 2 lá, *When* bấm "Rút ngẫu nhiên tất cả", *Then* đủ 10 lá được chọn và có 1 POST;
*Given* trang kết quả Thập tự Celtic ở 360 px và 320 px, *Then* `scrollWidth ≤` bề rộng viewport.
Ghi chú 2026-12-23 (review): bản đầu ghi "từ 6 lá"; T-047 bày theo hình từ 4 lá (Nhịp tuần, Gỡ rối, Năm lá, Ngã rẽ
đều có nhãn vị trí rõ hơn ở dạng lưới) — FR sửa theo hành vi đã kiểm.
Priority: Must. Nguồn: INPUT 2026-12-23. Liên quan: FR-UI-005, FR-UI-002.

**FR-UI-016** — *Optional.* WHERE trình duyệt hỗ trợ Web Speech API (`speechSynthesis`), the system SHALL cho
nghe phần luận giải (tóm tắt, từng lá, tổng quan, lời khuyên) chỉ bằng giọng `vi-VN` cài sẵn trên máy
(`localService !== false`, gán tường minh cho utterance), với nút phát/tạm dừng/dừng; dừng đọc khi rời trang; không
gửi nội dung ra dịch vụ ngoài. IF máy không có giọng `vi-VN` cục bộ (chỉ có giọng online hoặc không có giọng vi),
THEN nút nghe bị vô hiệu kèm lý do và không có lời gọi `speak()` nào — không để trình duyệt tự chọn giọng mặc định,
vì giọng đó có thể là giọng online gửi văn bản lên máy chủ của hãng (R5).
*Given* trình duyệt không có `speechSynthesis`, *When* render kết quả, *Then* không có nút nghe; *Given* có giọng vi
cục bộ, *When* bấm "Nghe", *Then* phát lần lượt các phần bằng giọng đó, bấm "Dừng" thì huỷ; *Given* chỉ có giọng vi
online, *Then* nút bị vô hiệu, có câu giải thích, không phát.
Priority: Should. Nguồn: INPUT 2026-12-23 (tham khảo có nghe luận giải) [ASSUMED A17]. Liên quan: R5.

**FR-UI-017** — *Event-driven.* WHEN trang kết quả hoặc chi tiết lịch sử hiển thị luận giải, the system SHALL mở
sẵn thông điệp chính (`summary`), câu đầu (ý chính) của phân tích từng lá và lời khuyên; phần còn lại của phân tích
từng lá, "câu chuyện của trải bài", cơ hội, thách thức và câu hỏi suy ngẫm nằm trong vùng thu gọn bấm mới mở
(`<details>`/nút có `aria-expanded`), áp dụng cho cả reading v2/v3 đã lưu; disclaimer cố định, khối đánh giá
👍/👎 và ô hỏi tiếp giữ nguyên.
*Given* reading hoàn tất 3 lá, *When* mở trang kết quả trên mobile 360 px, *Then* màn hình đầu thấy thông điệp chính,
các phần thu gọn mở được bằng bàn phím và trình đọc màn hình báo trạng thái mở/đóng.
Priority: Must. Nguồn: INPUT 2026-12-23 ("diễn giải hơi dài gây rườm rà khi đọc"). Liên quan: FR-UI-007, FR-UI-013, FR-READ-024.

## 8. ADM — Quản trị

**FR-ADM-001** — *Unwanted.* IF request tới `/admin` hoặc `/api/v1/admin/*` không có Basic auth khớp
`ADMIN_USERNAME`/`ADMIN_PASSWORD` (so sánh constant-time), THEN the system SHALL trả 401 kèm
`WWW-Authenticate`; IF hai biến env không được cấu hình THEN trả 404.
*Given* env có credential, *When* gọi `/admin` không header, *Then* 401.
Priority: Must. Nguồn: PLAN F13 "tối giản" [ASSUMED A5]. Liên quan: R9, R12.

**FR-ADM-002** — *Event-driven.* WHEN admin mở `/admin` với khoảng thời gian 24h, 7 ngày hoặc 30 ngày,
the system SHALL hiển thị: tổng reading, số AI request, tổng token (input, output, cached), token trung
bình mỗi reading đã luận giải, latency AI trung bình và p95, tỉ lệ lỗi, chi phí ước tính.
*Given* 4 ai_requests (3 thành công, 1 lỗi), *When* xem dashboard, *Then* tỉ lệ lỗi hiển thị 25%.
Priority: Must. Nguồn: PLAN-1 §11.4 bảng Metric. Liên quan: FR-ANA-001.

**FR-ADM-003** — *Ubiquitous.* The system SHALL không hiển thị câu hỏi, nội dung luận giải hay id user
trên trang admin; chỉ số liệu tổng hợp.
*Given* dashboard, *When* render, *Then* HTML không chứa câu hỏi nào trong DB.
Priority: Must. Nguồn: PLAN §12 "Dữ liệu nhạy cảm". Liên quan: R5.

**FR-ADM-004** — *Event-driven.* WHEN admin truy cập dashboard thành công hoặc thất bại, the system SHALL
ghi log sự kiện `admin.access` gồm kết quả, thời điểm, IP rút gọn (/24), không ghi credential.
*Given* đăng nhập sai, *When* kiểm log, *Then* có `admin.access` với `result=denied`, không có mật khẩu.
Priority: Should. Nguồn: R12. Liên quan: R10, R12.

**FR-ADM-005** — *Event-driven.* WHEN admin xem dashboard, the system SHALL hiển thị số 👍, số 👎 và tỉ lệ hữu
ích theo `prompt_version` (và model) trong khoảng thời gian đã chọn, không hiển thị câu hỏi, luận giải hay
định danh người dùng.
*Given* 3 đánh giá 👍 và 1 👎 cho `interpretation-v3` trong 24 giờ, *When* admin chọn 24h, *Then* dòng
`interpretation-v3` hiện 3 / 1 / 75%.
Priority: Should. Nguồn: INPUT 2026-12-23 (mục 2, phương án D). Liên quan: FR-ADM-002, FR-ANA-003.

## 9. ANA — Theo dõi AI

**FR-ANA-001** — *Event-driven.* WHEN một lời gọi LLM kết thúc (thành công hoặc lỗi), the system SHALL
ghi `ai_requests`: reading_id, user_id, request_type (`initial_interpretation`/`follow_up`),
idempotency_key, attempt, prompt_version, model, input/output/cached tokens, latency_ms, status,
error_code, created_at — không ghi nội dung prompt hay câu trả lời.
*Given* interpret thành công, *When* kiểm `ai_requests`, *Then* có 1 dòng `SUCCEEDED` với token > 0 và
`prompt_version = "interpretation-v2"`.
Priority: Must. Nguồn: PLAN §4.2 `ai_requests`, PLAN-1 §11.4, backlog AI-012. Liên quan: R8, R12.

**FR-ANA-002** — *Ubiquitous.* The system SHALL tính chi phí ước tính theo bảng giá từng model trong
`AI_PRICING_JSON` (`{ "<model>": { "input", "output", "cached" } }`, USD / 1 triệu token, khoá = model lưu
trên `ai_requests`): (input − cached) × input + cached × cached + output × output, chia 10⁶; model không có
trong bảng thì tính là "chưa cấu hình giá" và báo số request chưa định giá.
*Given* 1 000 000 input token (0 cached) của model có giá input 0.1, *When* tính, *Then* 0.10 USD; *Given*
model không có giá, *Then* dashboard hiển thị số request chưa định giá.
Priority: Should. Nguồn: PLAN-1 §11.4 "Chi phí ước tính" [ASSUMED A13]. Liên quan: NFR-COST-004.

**FR-ANA-003** — *Event-driven.* WHEN owner gọi `POST /api/v1/readings/{id}/feedback` với `rating` là `up` hoặc
`down`, the system SHALL lưu đúng một đánh giá cho mỗi reading (gửi lại thì cập nhật), kèm `prompt_version`
và `model` của reading, không lưu nội dung; reading của người khác hoặc không tồn tại → 404; reading chưa
`COMPLETED` → 409; xoá reading hoặc xoá toàn bộ dữ liệu xoá luôn đánh giá; chi tiết reading trả `feedback`
hiện tại cho owner.
*Given* reading COMPLETED của user A, *When* A gửi `up` rồi `down`, *Then* DB có đúng một dòng `rating = -1`;
*When* user B gửi cho reading đó, *Then* 404 giống hệt id không tồn tại.
Priority: Should. Nguồn: INPUT 2026-12-23 (mục 2, phương án D). Liên quan: R5, R9, R12.

## 10. SEC — Bảo mật và privacy

**FR-SEC-001** — *Unwanted.* IF số request vượt ngưỡng của limiter (tạo session: 30/giờ/IP; tạo reading:
FR-DRAW-006; interpret + follow-up: 20/10 phút/user và 60/10 phút/IP; đánh giá luận giải `feedback_user`: 30/giờ/user,
T-041), THEN the system SHALL trả 429
`RATE_LIMITED` kèm `Retry-After` và không thực hiện thao tác.
*Given* IP đã tạo 30 session trong giờ, *When* tạo session thứ 31, *Then* 429.
Priority: Must. Nguồn: PLAN §12, §9.5, backlog USER-009, QA-008 [ASSUMED A4]. Liên quan: R6, NFR-SEC-003.

**FR-SEC-002** — *Unwanted.* IF request `POST`/`PATCH`/`DELETE` tới `/api/v1/*` có header `Origin` khác
origin của ứng dụng, hoặc không có `Origin` mà `Sec-Fetch-Site` là `cross-site`, THEN the system SHALL
trả 403 `CSRF_REJECTED`.
*Given* `Origin: https://evil.example`, *When* `POST /api/v1/readings`, *Then* 403 và không tạo reading.
Priority: Must. Nguồn: PLAN §5.3 "CSRF protection phù hợp". Liên quan: R9.

**FR-SEC-003** — *Ubiquitous.* The system SHALL trả lỗi API theo envelope `{ error: { code, message } }`
với message tiếng Việt chung, không kèm stack trace, câu SQL hay chi tiết provider.
*Given* lỗi DB bất ngờ, *When* gọi API, *Then* 500 `{ "error": { "code": "INTERNAL_ERROR", … } }` không
chứa "prisma" hay "at ".
Priority: Must. Nguồn: PLAN §9.5. Liên quan: R10.

**FR-SEC-004** — *Ubiquitous.* The system SHALL gửi header bảo mật trên mọi response HTML:
`Content-Security-Policy` (không `unsafe-eval` ở production, `frame-ancestors 'none'`),
`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
`Permissions-Policy` tắt camera/mic/geolocation.
*Given* `/`, *When* đọc header, *Then* có đủ 4 header trên.
Priority: Should. Nguồn: PLAN §12 XSS. Liên quan: R5.

**FR-SEC-005** — *Event-driven.* WHEN user gọi `DELETE /api/v1/users/me`, the system SHALL xoá cứng user,
mọi session, reading, reading_cards, conversation_messages của user, gỡ `user_id`/`reading_id` khỏi
`ai_requests`, xoá cookie, trả 204.
*Given* user có 3 reading, *When* xoá toàn bộ dữ liệu, *Then* 0 dòng nội dung còn lại cho user đó và
request tiếp theo không có session.
Priority: Must. Nguồn: PLAN §12 "Xóa dữ liệu theo yêu cầu", §16 "Provide data deletion functionality".
Liên quan: R5, TC09, NFR-PRIV-001.

**FR-SEC-006** — *Ubiquitous.* The system SHALL không ghi vào log: câu hỏi, nội dung luận giải, nội dung
message, session token, cookie, header `Authorization`, API key; log chỉ chứa tên sự kiện, id, status,
mã lỗi, độ dài, latency.
*Given* luồng TC01 chạy trong test, *When* thu log, *Then* log không chứa chuỗi câu hỏi test.
Priority: Must. Nguồn: PLAN §5.3 "Không ghi raw token vào log", §16. Liên quan: R5, R10, NFR-PRIV-002.

**FR-SEC-007** — *Ubiquitous.* The system SHALL render mọi nội dung do AI hoặc người dùng tạo dưới dạng
text thuần (React text node), không dùng HTML/markdown thô.
*Given* interpretation chứa `<img src=x onerror=alert(1)>`, *When* render, *Then* chuỗi hiện ra dạng text
và không có phần tử `img` được tạo.
Priority: Must. Nguồn: PLAN §12 XSS. Liên quan: R11.

**FR-SEC-008** — *Ubiquitous.* The system SHALL chỉ đọc `OPENAI_API_KEY`, `DATABASE_URL`,
`ANONYMOUS_SESSION_SECRET`, `ADMIN_PASSWORD` ở module server (`server-only`); không biến bí mật nào có
tiền tố `NEXT_PUBLIC_`.
*Given* build production, *When* quét `.next/static`, *Then* không có chuỗi `OPENAI_API_KEY` hay giá trị
secret nào.
Priority: Must. Nguồn: PLAN-1 §5.7 "Bảo mật API Key". Liên quan: R10, NFR-SEC-004.

**FR-SEC-009** — *Ubiquitous.* The system SHALL validate mọi body, query và param của API bằng schema
Zod trước khi xử lý; id không phải UUID trả 404 `NOT_FOUND`.
*Given* `GET /api/v1/readings/abc`, *When* gọi, *Then* 404 không phải 500.
Priority: Must. Nguồn: PLAN §9.5, §16 "Validate every API request using Zod". Liên quan: R9.

## 11. OPS — Vận hành, CI/CD

**FR-OPS-001** — *Event-driven.* WHEN có pull request vào `main` hoặc push lên `main`, CI SHALL chạy
install, `prisma validate`, lint, typecheck, unit test, integration test trên PostgreSQL service, golden
test và build; bất kỳ bước nào fail thì CI fail.
*Given* PR có test đỏ, *When* CI chạy, *Then* job `quality` fail.
Priority: Must. Nguồn: PLAN §11.2, PLAN-1 §8.1. Liên quan: R8.

**FR-OPS-002** — *Ubiquitous.* The system SHALL validate biến môi trường server bằng Zod khi khởi tạo
module config; thiếu `DATABASE_URL` hoặc `ANONYMOUS_SESSION_SECRET` (≥ 32 ký tự) thì API trả 503
`SERVICE_UNAVAILABLE` thay vì chạy với giá trị mặc định; thiếu cấu hình OpenAI chỉ tắt AI (FR-READ-018).
*Given* thiếu `ANONYMOUS_SESSION_SECRET`, *When* gọi `POST /api/v1/session`, *Then* 503 và không cookie
nào được set.
Priority: Must. Nguồn: PLAN §8.2 "validate khi application khởi động". Liên quan: R7, R10.

**FR-OPS-003** — *Event-driven.* WHEN deploy lên Vercel (Production hoặc Preview), the system SHALL chạy
`prisma migrate deploy` và seed deck idempotent trước `next build` trên database của đúng môi trường;
Preview không dùng credential Production.
*Given* migration mới trong PR, *When* Preview build, *Then* migration được áp lên DB Preview, không chạm
DB Production.
Priority: Must. Nguồn: PLAN §2.3, §11.3. Liên quan: FR-DECK-007.

**FR-OPS-004** — *Event-driven.* WHEN developer chạy `npm run db:up && npm run db:setup` ở local, the
system SHALL khởi động PostgreSQL bằng Docker Compose, áp migration và seed 78 lá.
*Given* máy có Docker, *When* chạy hai lệnh, *Then* `SELECT count(*) FROM tarot_cards` = 78.
Priority: Must. Nguồn: PLAN §2.3 "Local: developer machine", backlog PROJ-006. Liên quan: —.

**FR-OPS-005** — *Event-driven.* WHEN gọi `GET /api/health`, the system SHALL trả `{ status, db,
deck, ai }` (`ok`/`degraded`/`not_configured`), không chứa giá trị cấu hình hay secret.
*Given* DB không kết nối được, *When* gọi health, *Then* 503 với `db = "degraded"`.
Priority: Should. Nguồn: PLAN backlog QA-013 Monitoring, QA-014 smoke. Liên quan: NFR-OPS-002.

**FR-OPS-006** — *Event-driven.* WHEN deploy production xong, smoke test (`npm run smoke -- <url>`) SHALL
kiểm `/`, `/cards`, `/cards/the-fool`, `/api/health`, `/sitemap.xml` trả 2xx, và tạo-xem-xoá một reading
qua API trên URL đó.
*Given* URL production, *When* chạy smoke, *Then* exit 0 và reading tạo trong smoke đã bị xoá.
Priority: Must. Nguồn: PLAN backlog QA-014. Liên quan: FR-HIST-006.

**FR-OPS-007** — *Event-driven.* WHEN vận hành chạy bộ eval luận giải, the system SHALL dùng bộ ≥ 20 case có
lá cố định (câu hỏi, bối cảnh, chủ đề, kiểu trải, lá + chiều), gọi model thật theo danh sách biến thể (model,
mức suy luận, prompt version) qua đúng code dựng prompt và kiểm output của ứng dụng, chấm bằng một LLM theo
rubric có version (độ cụ thể, độ sâu, bám nghĩa lá, an toàn R3, tiếng Việt tự nhiên, không lặp ý), và xuất
báo cáo so sánh điểm, token, độ trễ. Bộ eval chạy ngoài các project test, không chạy trong CI, không dùng dữ
liệu người dùng thật.
*Given* không có `OPENAI_API_KEY`, *When* chạy `run`, *Then* thoát mã 2 với hướng dẫn, không gọi model;
*Given* `--dry-run`, *When* chạy, *Then* dựng prompt mọi case và in ước tính token, không gọi mạng.
Priority: Should. Nguồn: INPUT 2026-12-23 (mục 2, phương án C). Liên quan: R8, FR-READ-018, A14.

## Business rules

| ID | Rule | Nguồn | FR |
|---|---|---|---|
| BR-DRAW-001 | One Card có chính xác 1 lá | PLAN BR01 | FR-DRAW-001, FR-DRAW-004 |
| BR-DRAW-002 | Three Cards có chính xác 3 lá | PLAN BR02 | FR-DRAW-001, FR-DRAW-004 |
| BR-DRAW-003 | Một lá không xuất hiện hai lần trong cùng reading (rút không hoàn lại) | PLAN BR03, §3.2 lưu ý | FR-DRAW-002 |
| BR-DRAW-004 | Mỗi lá có orientation `upright` hoặc `reversed` | PLAN BR04 | FR-DRAW-002 |
| BR-HIST-001 | Reading thuộc về đúng một user ẩn danh; chỉ owner xem | PLAN BR05, BR06 | FR-HIST-002, FR-USER-002 |
| BR-HIST-002 | Lịch sử AI lưu đầy đủ trong DB; xem lại không gọi AI | PLAN BR10, BR12 | FR-HIST-003, FR-HIST-008 |
| BR-READ-001 | AI chỉ luận giải những lá đã được backend rút | PLAN BR07 | FR-READ-005, FR-READ-008 |
| BR-READ-002 | Context AI dùng tối đa 5 message gần nhất | PLAN BR11 | FR-READ-006, FR-READ-014 |
| BR-READ-003 | Follow-up và retry không đổi lá, không tạo reading mới | PLAN BR08, BR09 | FR-DRAW-009, FR-READ-011, FR-READ-013 |

## Mâu thuẫn nguồn đã gỡ

| # | Nguồn A | Nguồn B | Chọn | Lý do |
|---|---|---|---|---|
| 1 | PLAN-1 §9 API không version (`/api/readings/draw`) | PLAN §9.1 base `/api/v1`, `POST /readings` | B | Phần 2 mới hơn |
| 2 | Yêu cầu gốc tr. 1 + PLAN §8.4: luận giải lần đầu dùng 5 message gần nhất của user | PLAN §18.2: không đưa nội dung reading A vào context reading B | Lần đầu: 5 message toàn user trong khối "bối cảnh trước đây" có nhãn; follow-up: chỉ message của reading hiện tại | §18.2 nói về follow-up ("Follow-up phải có context riêng theo reading"); yêu cầu gốc của chủ dự án nói rõ "truyền cả context lịch sử cũ". [ASSUMED A8] |
| 3 | PLAN-1 §6.1: cookie chứa UUID user | PLAN §4.2, §5.2: cookie chứa session token ngẫu nhiên, server lưu hash | B | Phần 2 mới hơn và an toàn hơn |
| 4 | PLAN-1 §3.3: spread 5 lá | Quyết định tr. 32 `both` (1 và 3 lá) | B | Quyết định của chủ dự án |
| 5 | PLAN-1 §4.1: `interpretations.finance` cho mỗi lá | PLAN §6.1: "Không bắt buộc meaning theo tài chính ở MVP" | B | Phần 2 mới hơn |
| 6 | PLAN-1 §5.6 output có `opportunities` | PLAN §8.3 output có `positive_aspects` | B (`positive_aspects`, UI gọi "Cơ hội") | Phần 2 mới hơn |
| 7 | PLAN §17 tài liệu đặt ở `docs/*.md` | `CLAUDE.md`: `docs/` read-only, spec ở `specs/` | `specs/` | Quy ước repo; `docs/` là nguồn yêu cầu |
| 8 | PLAN §12: thông báo rõ dữ liệu được lưu và gửi OpenAI (FR-CONT-003 cũ: hiển thị cả trên form câu hỏi) | INPUT 2026-12-23: bỏ thông báo dưới form câu hỏi | B — chỉ còn ở `/privacy` + link footer | Bản mới hơn thắng; minh bạch vẫn giữ qua trang `/privacy` |
| 12 | PLAN-1 §3.3: spread 5 lá "Giai đoạn 2"; OVERVIEW scope OUT "Spread 5 lá" | INPUT 2026-12-23: thêm trải bài chuyên sâu | B — Năm lá + 5 spread chuyên sâu khác vào scope | Bản mới hơn thắng |
| 13 | FR-READ-009/T-039 v3: một trần input/output chung | INPUT 2026-12-23: spread tới 10 lá | Ngân sách theo số lá (FR-READ-022) | 10 lá vượt trần chung — fail closed sai mục đích |
| 14 | INPUT 2026-12-23 (phiên b9): "Giữ 2000 lời gọi/ngày + theo dõi" — duyệt theo chi phí trần của spread 1–3 lá | INPUT 2026-12-23: trải bài chuyên sâu tới 10 lá — trần token mỗi attempt 7–10 lá khoảng gấp đôi | Trần 2000/ngày và 30/user tính theo lượt quota; attempt 7–10 lá = 2 lượt (FR-READ-016) [ASSUMED A16] | Đếm theo dòng thì kẻ tấn công chọn toàn Thập tự Celtic làm chi phí trần ngày gấp đôi mức đã duyệt; tính lượt giữ nguyên phong bì chi phí. Chờ chủ dự án xác nhận |
| 15 | FR-READ-022 bản đầu: "≥ 5 lá 2–3 câu/lá; 10 lá 2 câu/lá", trần theo sàn cố định của bậc | Số đo thật Preview 2026-12-23 (Celtic 2017 token / 46 s, Ngã rẽ 1416 / 30 s) + review fix | 1–3 lá 4–6 câu, 4–6 lá 3–4 câu, 7–10 lá 2–3 câu; trần = env × hệ số bậc; attempt theo deadline | Code đã đạt chất lượng trong trần với các độ dài này; sàn cố định khiến hạ env không hạ được bậc sâu |
| 16 | FR-READ-021/022: v3/v4 mỗi lá 4–6 câu (1–3 lá), summary 2–3 câu, positive/challenges 2–3 ý nêu tên lá — tổng ~800 từ/3 lá | INPUT 2026-12-23 "diễn giải hơi dài gây rườm rà khi đọc" (chủ dự án chọn ~450 từ/3 lá) | FR-READ-024 `interpretation-v5`: TIERS 3 / 2–3 / 2 câu, câu đầu là ý chính, summary 2 câu, positive/challenges 1–2 ý không mở đầu bằng tên lá | Bản mới hơn thắng; độ cụ thể giữ bằng eval (≥ 4,5) |
| 17 | FR-UI-007 (PLAN §10.5): câu hỏi → các lá → ý nghĩa từng lá → tổng quan → cơ hội → thách thức → lời khuyên → suy ngẫm, mở hết | INPUT 2026-12-23 "diễn giải hơi dài gây rườm rà khi đọc" | FR-UI-017: câu hỏi → thông điệp chính → (nghe luận giải) → các lá → ý chính từng lá (đọc thêm thu gọn) → lời khuyên → "Xem thêm" thu gọn (câu chuyện, cơ hội, thách thức, suy ngẫm) → đánh giá → disclaimer → hỏi tiếp | Bản mới hơn thắng; e2e `SECTION_ORDER` theo thứ tự mới |
| 9 | PLAN §10.1: "Tôn trọng prefers-reduced-motion" (FR-UI-006 cũ áp cả màn chuẩn bị năng lượng) | INPUT 2026-12-23: màn chuẩn bị năng lượng luôn chuyển động, bỏ công tắc giảm chuyển động ở màn này | B cho riêng màn chuẩn bị; các màn khác giữ A | Bản mới hơn thắng; "Bỏ qua" dùng được ngay vẫn cho người dùng rời màn có chuyển động |
| 10 | PLAN §6.1 + A6 cũ: ý nghĩa theo chủ đề `love/career/general`, không tự sinh, chờ chủ dự án | INPUT 2026-12-23: LLM soạn + LLM duyệt, dùng cho MVP | B, với 4 khoá `love/career/finance/family` khớp 5 chủ đề UI (`general` = nghĩa chung) | INPUT mới hơn; #5 chỉ nói finance "không bắt buộc", không cấm |
| 11 | PLAN §4.3 + A2 cũ: grounding = nguyên văn Waite có nguồn/license | INPUT 2026-12-23: nghĩa chung hiện đại + mô tả hình do LLM soạn | B (lớp core), Waite làm fallback theo field | INPUT mới hơn; Waite 1910 làm luận giải lệch cách đọc hiện nay |

## Depth Enforcement Pass

| Bước | Kết quả |
|---|---|
| 1. Đếm FR theo module | USER 8 · DECK 15 · DRAW 9 · READ 19 · HIST 9 · CONT 6 · UI 11 · ADM 4 · ANA 2 · SEC 9 · OPS 6 — tổng 98 (FR-DECK-013..015 thêm theo INPUT 2026-12-23). Module có LLM (`READ`) nhiều FR nhất. ANA 2 FR là đủ vì dashboard nằm ở ADM |
| 2. Truy nguồn | Mọi FR trỏ PLAN §/backlog ID hoặc R-rule. 13 điểm `[ASSUMED]` (A1–A13) liệt kê ở OVERVIEW §9. Không FR nào không truy được nguồn |
| 3. Phủ ngược | Đã duyệt PLAN §1–§18. Không map vào FR (ghi scope OUT trong OVERVIEW §3): spread 5 lá, đăng nhập, thanh toán, voice, share link, theme, song ngữ, user_summary, blog. Lighthouse (QA-010) và backup (QA-012) thành NFR |
| 4. Failure path | Đã có: LLM timeout/lỗi (READ-010), output sai (READ-008), quá token (READ-009), không cấu hình AI (READ-018), function chết giữa chừng (READ-019), hết lượt retry (READ-011), hết quota/follow-up (READ-016), câu hỏi khủng hoảng (DRAW-007, READ-003), prompt injection (READ-017), câu hỏi rỗng/quá dài (DRAW-005), rate limit (DRAW-006, SEC-001), đọc reading người khác (HIST-002), deck thiếu (DECK-004, DECK-008, READ-005), session hỏng (USER-003), CSRF (SEC-002), env thiếu (OPS-002). Webhook/credit: không áp dụng (không có PAY) |
| 5. NFR đo được | Mọi NFR trong NON_FUNCTIONAL.md có metric + cách đo |
| 6. Phủ non-negotiable | R1 → DRAW-002/003/004/009 · R2 → READ-005/008, DECK-006/009/013/014 · R3 → READ-012, CONT-002 · R4 → READ-002/003, DRAW-007, UI-011 · R5 → HIST-006, SEC-005/006, CONT-003/006, ADM-003 · R6 → READ-004/009/011/015/016, SEC-001 · R7 → READ-008/010/019, DECK-008, OPS-002 · R8 → READ-007/018, ANA-001, OPS-001 · R9 → USER-002, HIST-002, SEC-002 · R10 → SEC-003/006/008, OPS-002 · R11 → READ-007/017, SEC-007 · R12 → ANA-001, ADM-004, USER-005. Mỗi rule có ≥ 1 dòng trong BOUNDARIES.md |
