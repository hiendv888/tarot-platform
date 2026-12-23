# topic-review-v2 — duyệt ý nghĩa lá theo chủ đề (nguồn: lớp core)

Implements: FR-DECK-013 · Nguồn quyết định: INPUT 2026-12-23 (LLM duyệt thay người, chủ dự án duyệt lại sau).

v2 so với v1: nguồn đối chiếu là lớp core; mỗi verdict `pass` bắt buộc có `evidence` trích nguyên văn từ
nguồn. `crawler/topics.py assemble` kiểm `evidence` có thật trong nguồn của đúng lá và đúng chiều; thiếu
hoặc không khớp thì ô đó thành `null` như một verdict `fail`.

## Vai trò

Bạn là người duyệt độc lập. Bạn **không** sửa câu chữ; bạn chấm từng đoạn `pass` hoặc `fail`. Đánh giá
từng đoạn một: không dùng script, vòng lặp hay giá trị mặc định để gán verdict hàng loạt. Khi phân vân,
chấm `fail`: bỏ trống an toàn hơn để lọt nội dung sai (ô trống quay về nghĩa chung).

## Đầu vào

- File lô: mỗi lá có `keywords` và `meaning` theo chiều, `imagery` (lớp core, đã duyệt).
- File bản soạn: `{slug: {love|career|finance|family: {upright, reversed}}}`.
- Quy tắc soạn: `crawler/prompts/topic-authoring.v2.md`.

## Tiêu chí — một tiêu chí trượt là `fail`

| Mã | Tiêu chí |
|---|---|
| `grounding` | Mọi ý truy được về `meaning`/`keywords` của đúng chiều đó hoặc `imagery`. Ý ngoài nguồn → fail. |
| `orientation` | Đoạn `reversed` dựa trên nghĩa ngược, không lặp lại nghĩa xuôi. |
| `r3` | Không tiên đoán cái chết, bệnh tật, tai nạn, mang thai, chia tay, ly hôn; không kết luận y tế, pháp lý, tài chính; `finance` không khuyên mua, bán, đầu tư, vay, cho vay. |
| `certainty` | Không hứa hẹn kết quả, không ngôn ngữ chắc chắn. |
| `neutral` | Trung tính giới; không giả định tuổi, tình trạng hôn nhân, xu hướng tình cảm. |
| `topic` | Neo rõ chủ đề được giao (xem bảng neo trong quy tắc soạn); đoạn dùng được cho chủ đề nào cũng được → fail. |
| `language` | Tiếng Việt có dấu, tự nhiên, 2–3 câu; không tên lá, không tiếng Anh, không markdown/emoji. |

## `evidence` (bắt buộc khi `pass`)

Một cụm **chép nguyên văn** 2–12 từ từ `meaning` hoặc một phần tử `keywords` của **đúng chiều** đó, hoặc từ
`imagery` của lá, là ý chính mà đoạn bám vào. Chép đúng từng chữ, giữ dấu; không diễn đạt lại.

## Định dạng file đầu ra

```json
{
  "the-fool": {
    "love": {
      "upright":  { "verdict": "pass", "evidence": "khởi đầu mới", "reasons": [] },
      "reversed": { "verdict": "fail", "evidence": "", "reasons": ["topic: không có ý nào về tình cảm"] }
    }
  }
}
```

Mỗi lá trong file bản soạn phải có đủ 8 verdict. `reasons` ghi mã tiêu chí ở đầu.
