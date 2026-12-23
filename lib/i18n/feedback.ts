// Implements: FR-UI-013 — chuỗi giao diện tiếng Việt của khối đánh giá luận giải 👍/👎 trên trang kết quả và chi tiết
// lịch sử. Chỉ chuỗi, không có domain logic. Tách riêng để không sửa chung lib/i18n/result.ts với lane khác.

export const feedbackText = {
  question: "Luận giải này có hữu ích với bạn không?",
  /** Tên nút cho trình đọc màn hình và nhãn hiển thị cạnh emoji. */
  ratings: { up: "Hữu ích", down: "Chưa hữu ích" },
  sending: "Đang gửi đánh giá…",
  thanks: "Cảm ơn bạn đã đánh giá.",
  failures: {
    generic: "Chưa gửi được đánh giá. Vui lòng thử lại.",
    rateLimited: "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.",
    notCompleted: "Luận giải chưa hoàn tất nên chưa thể đánh giá.",
    notFound: "Không tìm thấy lần trải bài này.",
  },
} as const;
