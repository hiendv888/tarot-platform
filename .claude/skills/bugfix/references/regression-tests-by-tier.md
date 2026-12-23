# Regression test theo tầng — chi tiết

Bổ trợ cho `/bugfix`. `SKILL.md` giữ phần không được quên; file này giữ phần cơ chế. Đường dẫn và
lệnh cụ thể theo `specs/TECHNICAL.md` (§Lệnh chuẩn, §Golden test).

## Diễn giải / LLM

Fixture mới ở `<golden-dir>/<capability>/<bug-slug>/`, đủ bốn file:

| File | Nội dung |
|---|---|
| `input.json` | spread, lá đã rút (id, vị trí, chiều), câu hỏi **đã redact**, locale, deck content version |
| `llm-response.json` | phản hồi LLM gây lỗi — lấy từ bản ghi reading lỗi (đã redact) hoặc dựng tay tái hiện đúng hình dạng |
| `expected.json` | assertion viết từ FR: lá nào phải được nhắc, lá nào không được xuất hiện, có disclaimer, không có khẳng định cấm, trạng thái reading cuối |
| `meta.json` | `promptVersion`, `model`, `source` (`production-record` \| `handcrafted`), ngày, bug id |

Slug nói kịch bản, không nói số task: `celtic-cross-reversed-missing-card` sống lâu hơn `t-142`.

Assertion trên văn bản LLM phải **bền**: kiểm cấu trúc và sự kiện (id lá xuất hiện, section bắt buộc,
không có pattern cấm), không so khớp nguyên văn — so nguyên văn thì đổi một dấu phẩy trong prompt cũng
đỏ, và người ta sẽ "cập nhật expected" cho xanh, tức là sửa test để test xanh.

Bug prompt injection: câu hỏi tấn công vào `input.json`, fake LLM trả phản hồi "bị thuyết phục"; test
assert pipeline vẫn chặn được (post-check, lá không đổi, không lộ prompt). Thêm cả biến thể tiếng Việt.

## Safety

Bộ test safety là danh sách câu → nhãn mong đợi. Bug lọt: thêm câu gốc + 3 biến thể (không dấu, viết
tắt/teencode, lồng trong câu hỏi tình cảm). Bug chặn nhầm: thêm câu vào nhóm "không được chặn". Chạy
toàn bộ bộ test — sửa ngưỡng cho câu này hay làm lọt câu khác.

## Draw / reading lifecycle

Inject nguồn ngẫu nhiên qua interface (không monkey-patch CSPRNG toàn cục). Lá trùng: RNG giả trả cùng
chỉ số hai lần, assert engine vẫn ra lá khác nhau. Kẹt state: feed **chuỗi** sự kiện (timeout giữa
stream, retry, user huỷ) và assert chuỗi transition + trạng thái ledger sau cùng. Dùng clock giả,
không sleep — không hook nào quét thư mục test, kỷ luật nằm ở người viết.

## Thanh toán / ledger

Integration test trên DB thật. Fake provider phải dựng được bốn tình huống:

1. webhook hợp lệ đến **hai lần** → một entry ledger;
2. webhook **sai chữ ký** → 4xx, không entry nào;
3. webhook đến **trước** khi request tạo đơn commit (sai thứ tự);
4. hai request song song cùng tiêu credit cuối cùng → đúng một thành công.

Mọi test ledger assert `idempotency_key` của lần retry thứ N **bằng** lần đầu. Sinh key mới mỗi lần
retry là bug trừ-hai-lần thường gặp nhất, và test không assert thì không ai thấy.

## Quyền / dữ liệu

Test hai-user: tạo A và B, A tạo tài nguyên, B gọi đúng endpoint với id của A → 404 (không 403, để
không xác nhận tài nguyên tồn tại — theo quyết định ở DESIGN §7). Lặp cho đọc, sửa, xoá, share, export.
Bug xoá không sạch: assert sau khi xoá thì DB, cache, search index và share link đều không còn dữ liệu.

## Frontend

Payload XSS (`<img onerror>`, link `javascript:`, markdown lồng HTML) thành fixture cho component render
diễn giải. Bug hiển thị: component test với props tái hiện; e2e chỉ khi bug nằm ở tương tác nhiều bước.
