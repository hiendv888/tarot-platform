# Lớp nghĩa chung hiện đại + mô tả hình (core) — 2026-12-23

`core.json`: 78 lá × {keywords xuôi/ngược, meaning xuôi/ngược, imagery}. `content_version` 2026.12.23-1,
`deck_content_version` 2026.12.23-1, `review_status: llm-reviewed`. Chủ dự án duyệt lại sau.

## Quy trình và số liệu

| Bước | Prompt | Model | Kết quả |
|---|---|---|---|
| 1. Soạn | `prompts/core-authoring.v1.md` | claude-opus-5-5, 5 agent theo nhóm lá | 390 field, cổng `check.py` 0 lỗi |
| 2. Duyệt văn bản | `prompts/core-review.v1.md` | claude-sonnet-5, context riêng | keywords + meaning 312/312 pass; imagery 73/78 |
| 3. Kiểm imagery bằng ảnh thật | `prompts/imagery-verify.v1.md` | claude-opus-5-5, mở `public/tarot/cards/<slug>.webp` | 60/78 pass; 18 lá sửa theo ảnh |
| 3b. Chuẩn hoá trái/phải | — | orchestrator | 6 lá thêm "của nhân vật" cho tay phải/trái, nội dung giữ nguyên |
| 4. Soi lại bản sửa bằng ảnh | `prompts/imagery-recheck.v1.md` | claude-opus-5-5, context riêng | 24/24 pass |

Kết quả cuối: 390/390 field có giá trị, 0 `null`. Log loại: `audit/rejected.log` (rỗng). Bản nháp và mọi
verdict: `audit/drafts/`, `audit/reviews/`.

Bước 3 thay verdict của bước 2 cho `imagery`. Lý do: duyệt bằng trí nhớ không tin được. Bản nháp sai chi
tiết ở 17/78 lá (ví dụ The Lovers đảo vị trí hai cây, Strength sai tư thế sư tử). Reviewer văn bản cũng
sai 2/5 lần fail của chính nó (Three of Pentacles có ba nhân vật chứ không phải hai; cánh Temperance màu
đỏ sẫm chứ không phải cam).

## Quy ước trong `imagery`

- "tay phải/tay trái của nhân vật" (hoặc "của sinh vật") = tay theo cơ thể nhân vật.
- "bên trái/bên phải hình", "góc trên bên trái" = vị trí theo góc nhìn người xem.
- Tả theo chiều xuôi của hình; lá rút ngược thì hình hiển thị lộn ngược, nhưng imagery không đổi.

## Gợi ý tích hợp (T-034)

- Đặt `core.json` ở `data/tarot/interpretations/core.json`; bốn prompt vào `crawler/prompts/`.
- `check.py` gộp vào crawler thành `validate_core` (header + provenance + phiên bản deck + đủ ô + cổng
  độ dài/cụm cấm/markup), giống `validate_topics`.
- Prompt `interpretation-v2`: nói rõ imagery chỉ là mô tả hình để gắn lời luận giải với lá người dùng đang
  nhìn; chỉ nhắc chi tiết có trong imagery; không suy ra nghĩa từ imagery khi trái với meaning.
- `assemble.py`, `check_imagery.py` giữ làm bản ghi quy trình; đường dẫn trong đó trỏ vào scratchpad.
