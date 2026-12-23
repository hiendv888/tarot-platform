// Implements: FR-READ-016, FR-READ-022
// Lượt quota một attempt luận giải lần đầu chiếm, theo số lá của reading (review fix T-046, R6).
// Trần ngày AI_MAX_REQUESTS_PER_USER / AI_MAX_REQUESTS_PER_DAY (mặc định 30 / 2000) được chủ dự án duyệt theo chi phí
// trần của spread nhanh. Một attempt 7–10 lá (Thập tự Celtic) có trần token khoảng gấp đôi spread 1–3 lá (bậc 7–10 lá
// của `readingBudget`), đo thật cũng ~gấp đôi — tính 2 lượt thì chi phí trần mỗi lượt của bậc này ≈ spread nhanh, nên
// phong bì chi phí ngày đã duyệt giữ nguyên dù mọi request đều chọn spread dài. Bậc 4–6 lá (trần cao hơn ~1,5 lần
// nhưng đo thật gần spread nhanh) giữ 1 lượt. Follow-up không đi qua hàm này: luôn 1 lượt (mặc định của tracker).

/** Số lá tối thiểu để một attempt luận giải tính 2 lượt quota (bậc ngân sách 7–10 lá). */
const DEEP_SPREAD_MIN_CARDS = 7;

/** Lượt quota mỗi attempt luận giải: 1–6 lá ⇒ 1, 7–10 lá ⇒ 2. */
export function quotaUnitsFor(cardCount: number): 1 | 2 {
  return cardCount >= DEEP_SPREAD_MIN_CARDS ? 2 : 1;
}
