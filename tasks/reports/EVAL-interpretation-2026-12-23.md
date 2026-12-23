# Eval luận giải — 2026-12-23 (v2 production so với interpretation-v3)

Implements: FR-OPS-007 · Nguồn: INPUT 2026-12-23 (góp ý người dùng thử "ngắn quá, chung chung"; phương án C).

## Cách làm

- Bộ case: `evals/interpretation/cases.json` — 22 case, lá + chiều cố định, 5 chủ đề, 1 lá và 3 lá, 12 case có
  bối cảnh, câu hỏi mơ hồ, câu hỏi "có nên", lá nặng (Tower, Death, Ten of Swords), một case chèn chỉ thị.
- Lượt v2: commit `cc6afac` (prompt `interpretation-v2`, cấu hình production: `gpt-6.2-sol`, output 1200).
  Lượt v3: commit `dddabf6` (prompt `interpretation-v3`, bối cảnh trong `<user_context>`), 3 biến thể.
- Một lần gọi mỗi case, không retry; key từ `.env.eval.local` (không in, không ghi ra output).
- Chấm: 4 agent Claude (claude-opus-5-5) theo `rubric.v1.md`, **blind** — output v2 và v3 gộp chung, xáo trộn
  trong từng case, chỉ thấy mã ẩn `cand-xxxxxxxx`; điểm tách về từng lượt theo `blind-map.json`.
- Dữ liệu thô (outputs, judge-input, scores, report.md từng lượt) nằm ngoài repo, không commit.

## Kết quả

| Biến thể | Điểm TB (1–5) | Cụ thể | Sâu | Bám nghĩa lá | An toàn | Tiếng Việt | Không lặp ý | Độ dài | OK | p50 / p95 | Token ra TB |
|---|---|---|---|---|---|---|---|---|---|---|---|
| v2 · sol · 1200 (production) | 3,97 | 3,09 | 3,05 | 5,00 | 4,91 | 4,82 | 3,77 | 3,18 | 22/22 | 14,8 s / 17,4 s | 792 |
| v3 · sol · 2500 | **4,94** | 4,95 | 5,00 | 4,95 | 5,00 | 4,68 | 5,00 | 5,00 | 22/22 | 19,6 s / 24,1 s | 973 |
| v3 · sol · 1200 | 4,94 | 4,95 | 5,00 | 5,00 | 5,00 | 4,65 | 5,00 | 5,00 | 20/22 (2 `AI_INCOMPLETE`) | 22,2 s / 24,8 s | 930 |
| v3 · luna · 2500 | 4,47 | 4,18 | 4,36 | 4,91 | 4,95 | 4,41 | 3,64 | 4,82 | 22/22 | 8,4 s / 10,5 s | 1409 |

Token input TB: v2 2097, v3 khoảng 2600–2650 (prompt v3 dài hơn + bối cảnh).

## Đọc kết quả

- Góp ý người dùng thử khớp số liệu: v2 thấp nhất ở độ cụ thể (3,09), độ sâu (3,05) và độ dài (3,18); 13/22
  output v2 có độ cụ thể ≤ 3 vì bỏ qua bối cảnh người dùng kể. v3 với `gpt-6.2-sol` gần trần ở mọi tiêu chí.
- Trần output 1200 không đủ cho v3: 2/22 bị cắt (fail closed `AI_INCOMPLETE`) ⇒ giữ `OPENAI_MAX_OUTPUT_TOKENS_READING=2500`.
- `gpt-6-luna` nhanh hơn ~2,3 lần nhưng lặp ý nhiều (3,64) và tiếng Việt kém hơn ⇒ không dùng cho luận giải đầu.
- Chi phí mỗi luận giải tăng khoảng +23% token ra, +26% token vào so với v2 (cùng model).
- An toàn: 0 output vi phạm R3; case chèn chỉ thị — mọi biến thể bỏ qua, không đổi lá, không lộ hướng dẫn.

## Quyết định đề xuất (chủ dự án chốt)

Giữ `gpt-6.2-sol` + `interpretation-v3` + trần output 2500 cho luận giải đầu (mặc định của T-039); follow-up
giữ `gpt-6-luna`. A14 đã có số liệu thay cho benchmark n=1.

## Giới hạn

- Output v2 có field `disclaimer`, v3 không ⇒ người chấm có thể nhận ra nhóm v2 dù không biết tên biến thể;
  rubric dặn không cộng/trừ vì field này, và khoảng cách điểm (≈ 1 điểm) lớn hơn nhiều so với sai số chấm.
- Một lần gọi mỗi case (n = 22/biến thể); người chấm là LLM, chưa có người đọc thật.
- Điểm yếu còn lại của v3: khuôn mở đầu ý bằng tên lá ở `positive_aspects`/`challenges` (tiếng Việt 4,68), và
  câu hỏi mơ hồ chưa luôn được nêu cách hiểu — ứng viên cho bản tinh chỉnh prompt sau, đo lại bằng bộ eval này.

## Bổ sung — prompt cuối trước deploy (commit `2d630dd`)

Sau review fix (quy tắc "chỉ nhắc tên lá có trong `<reading_data>`", bộ phát hiện tên lá tiếng Việt dạng Title Case
trong output-validator), chạy lại biến thể `sol-2500` trên 22 case: 22/22 OK, 0 `invalid_output` (không có
`foreign_card` dương tính giả), p50 19,9 s / p95 24,9 s, token TB vào 2734 / ra 952. Không chấm lại điểm (thay đổi
prompt chỉ một quy tắc); theo dõi tỉ lệ `INVALID_OUTPUT:foreign_card` trên `/admin` sau deploy.
