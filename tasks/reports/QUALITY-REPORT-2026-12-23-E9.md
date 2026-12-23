# Quality report — E9 trải bài chuyên sâu (2026-12-23)

Nhánh `feat/deep-spreads-2026-12-23`. Task T-043..T-047. Nguồn: INPUT 2026-12-23 "tham khảo phần trải bài chuyên
sâu (keepember.com/vi/tarot) ⇒ apply thêm tính năng cho site hiện tại".

## Phạm vi

- 6 spread mới (Nhịp tuần, Năm lá, Ngã rẽ, Gỡ rối, Hai người, Thập tự Celtic), spread config v2 có nhóm, mục đích,
  bố cục và mô tả từng vị trí; migration CHECK `spread_type`.
- Prompt `interpretation-v4`: tên + nhóm + mục đích spread, vai trò vị trí, độ dài mỗi lá theo số lá.
- Ngân sách theo bậc số lá (env × hệ số), attempt theo deadline, quota có trọng số (7–10 lá = 2 lượt).
- UI: bộ chọn hai nhóm, "Rút ngẫu nhiên tất cả", bố cục Thập tự Celtic / lưới có nhãn, nghe luận giải (Web Speech,
  chỉ giọng vi-VN cục bộ).

## Verify (HEAD sau merge các lane review fix)

| Check | Kết quả |
|---|---|
| build + scan:bundle | PASS, 0 hit |
| typecheck + lint | PASS |
| unit | 1166 pass |
| integration (DB thật) | 217 pass |
| golden | 143 pass (gồm `crossroads-five-cards`, `celtic-cross-ten-cards`, `celtic-cross-worst-case`) |
| e2e (desktop + mobile) | 51 pass, 1 skip có chủ đích |
| boundary scan (16 pattern) | 0 hit |
| traceability | file mới đều có `Implements`, không có FR mồ côi |

Đo thật trên Preview (gpt-6.2-sol): Thập tự Celtic 46 s, 6155 / 2017 token; Ngã rẽ 30 s, 4470 / 1416 token.

## Review (spec compliance + security/privacy) và xử lý

| Finding | Mức | Xử lý |
|---|---|---|
| Read-aloud có thể gửi luận giải tới TTS online khi máy không có giọng vi cục bộ (R5) | MAJOR (cả hai reviewer) | Sửa: chỉ phát với giọng vi cục bộ gán tường minh; không có ⇒ không `speak()`, nút vô hiệu kèm lý do. Unit + e2e |
| Chi phí tối đa mỗi lượt quota tăng ~2× với 10 lá | MAJOR | Sửa: cột `ai_requests.quota_units`, attempt 7–10 lá = 2 lượt; A16 vẫn chờ chủ dự án duyệt |
| Env trần token/timeout chỉ là sàn với bậc sâu | MAJOR | Sửa: bậc = env × hệ số, hạ env là hạ mọi bậc |
| Độ dài mỗi lá lệch FR-READ-022 | MAJOR | FR sửa theo đo thật (mâu thuẫn #15) |
| Output cap không khớp timeout theo throughput | MINOR | Sửa: 4–6 lá 2500, 7–10 lá 4000 token |
| 10 lá chỉ một attempt | MINOR | Sửa: attempt theo deadline, attempt 2 khi lỗi sớm và còn ≥ 30 s |
| Follow-up trên reading nhiều lá có thể vượt trần input | MINOR | Sửa: cắt overall 2500 ký tự trong context follow-up |
| Prompt thiếu nhóm spread | MINOR | Sửa |
| Eval harness không dùng `readingBudget` | MINOR | Sửa (runner vẫn dùng output/timeout của variant — ghi ở T-046) |
| Spec drift FR-UI-015 / FR-READ-021 / DESIGN | MINOR | Sửa spec |
| Text SPREAD_CONFIG đi vào prompt không gắn version | MINOR | Test ghim sha256 cùng `INTERPRETATION_PROMPT_VERSION` |
| Rollback lùi làm UI cũ không đọc được reading chuyên sâu | MINOR | Runbook: rollback chỉ đi tiến |
| Migration CHECK giữ ACCESS EXCLUSIVE, không `lock_timeout` | MINOR | Không sửa file đã áp ở DB Preview (đổi checksum); bảng nhỏ; runbook cấm backup lúc deploy. Migration mới dùng `lock_timeout` + `NOT VALID`/`VALIDATE` |
| Thiếu test DOM read-aloud, Celtic 320 px, worst-case input | MINOR | Thêm e2e read-aloud, đo 320 px, golden worst-case |

## Việc mở

- Chủ dự án duyệt A16 (quota có trọng số) và A17 (nghe luận giải chỉ giọng trên máy).
- Phiên b9 làm `interpretation-v5` (luận giải gọn) + thu gọn trang kết quả trên nền nhánh này (T-048/T-049).
