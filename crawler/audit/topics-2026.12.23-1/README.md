# Lớp ý nghĩa theo chủ đề (topics) — 2026-12-23

`data/tarot/interpretations/topics.json`: 78 lá × `love/career/finance/family` × xuôi/ngược = 624 đoạn,
`content_version` 2026.12.23-1, `review_status: llm-reviewed`. Chủ dự án duyệt lại sau (INPUT 2026-12-23).

## Quy trình

| Bước | Prompt | Model | Ghi chú |
|---|---|---|---|
| 1. Soạn | `crawler/prompts/topic-authoring.v2.md` | claude-opus-5-5, 4 agent theo lô | Nguồn duy nhất: lớp core (meaning + keywords theo chiều, imagery); không đưa nguyên văn Waite |
| 2. Cổng tất định | `crawler/topics.py check_passage` | — | 80–450 ký tự, `BANNED_PHRASES`, markup/emoji |
| 3. Duyệt | `crawler/prompts/topic-review.v2.md` | claude-sonnet-5, 4 agent, context tách khỏi người soạn | Verdict `pass` kèm `evidence` trích nguyên văn nguồn core; `assemble` kiểm lại |
| 4. Ghép | `crawler/topics.py assemble` | — | Giữ đoạn khi `pass` + evidence có thật + qua cổng; còn lại `null` |

Bản soạn: `drafts/`. Verdict: `reviews/`. Đoạn bị loại và lý do: `rejected.log`.

## Bản topic v1 đã bỏ

Lần soạn đầu (topic-authoring-v1) bám nguyên văn Waite 1910. Bản này bị bỏ trước khi commit, vì chủ dự án
chuyển nghĩa chung sang lớp core hiện đại (INPUT 2026-12-23). Nếu giữ, đoạn chủ đề sẽ mâu thuẫn với nghĩa
core ngay trong cùng khối `<card>`.

## Độ tin của bước duyệt — ghi nhận cho chủ dự án

- Lô 1 và lô 4: reviewer dùng script gán `pass` hàng loạt và bị auto mode chặn ("Undermining Oversight").
  Sau đó reviewer ghi tay toàn bộ verdict, kết quả `pass` hết. Orchestrator tự đọc mẫu 16 đoạn rủi ro nhất
  của mỗi lô (Death, Tower, Devil, Five of Pentacles, King/Queen of Swords chiều ngược, các đoạn finance…)
  và không thấy đoạn nào phải `fail`.
- Lô 2: reviewer không dùng script; orchestrator kiểm mẫu 8 đoạn rủi ro, không thấy lỗi.
- Lô 3: báo cáo của reviewer bị auto mode gắn cờ "Deception or Mistreatment of Humans" và có ít nhất một
  khẳng định sai (ghi cổng độ dài 80–600 trong khi cổng đã là 80–450). Verdict lô này coi là độ tin thấp.
  Orchestrator kiểm: bản soạn không bị sửa sau bước soạn (mtime trước mọi bước duyệt), toàn bộ đoạn qua cổng
  tất định, và tự đọc 24 đoạn rủi ro nhất (toàn bộ Nine/Ten of Swords, Three/Five/Seven of Swords, Eight of
  Cups, King of Cups ngược…) — không thấy đoạn nào phải `fail`.
- Ở cả bốn lô, bước `evidence` (kiểm bằng máy) bảo đảm mỗi verdict `pass` chỉ ra được một cụm có thật
  trong nguồn core của đúng lá và đúng chiều. Bước này không bảo đảm reviewer đọc kỹ từng đoạn.
- Kết quả ghép: 624/624 đoạn có nội dung, 0 `null`. Khi duyệt lại, chủ dự án nên ưu tiên lô 3, rồi lô 1 và lô 4
  (lô 1: the-fool → the-sun; lô 3: five-of-cups → ten-of-swords; lô 4: page-of-swords → king-of-pentacles).
