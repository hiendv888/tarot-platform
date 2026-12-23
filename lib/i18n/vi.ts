// Implements: FR-UI-001, FR-READ-012 — chuỗi giao diện tiếng Việt dùng chung (chỉ tiếng Việt, không có domain logic).

export const vi = {
  brand: {
    name: "Tarot",
    tagline: "Trải bài tarot để lắng nghe chính mình",
    description:
      "Đặt câu hỏi, rút bài tarot và nhận luận giải dựa trên ý nghĩa 78 lá. Miễn phí, không cần đăng nhập.",
  },
  /** Câu tuyên bố cố định, hiển thị cạnh mọi kết quả và ở footer (R3). */
  disclaimer: "Kết quả tarot chỉ mang tính tham khảo, không thay thế tư vấn y tế, pháp lý hay tài chính.",
  nav: {
    label: "Điều hướng chính",
    home: "Trang chủ",
    reading: "Trải bài",
    cards: "Lá bài",
    history: "Lịch sử",
    about: "Giới thiệu",
  },
  footer: {
    intro: "Một không gian tối giản để đặt câu hỏi, rút bài và suy ngẫm. Lá bài do hệ thống rút, AI chỉ giúp diễn giải.",
    linksLabel: "Liên kết",
    privacy: "Quyền riêng tư",
  },
  common: {
    skipToContent: "Bỏ qua, tới nội dung chính",
    close: "Đóng",
    retry: "Thử lại",
    backHome: "Về trang chủ",
    startReading: "Bắt đầu trải bài",
    loading: "Đang tải…",
  },
  errors: {
    notFoundTitle: "Không tìm thấy trang",
    notFoundBody: "Trang bạn tìm không tồn tại hoặc đã được chuyển đi.",
    errorTitle: "Đã có lỗi xảy ra",
    errorBody: "Trang chưa tải được. Bạn có thể thử lại, hoặc quay về trang chủ.",
    errorCode: "Mã lỗi",
  },
  home: {
    title: "Lắng nghe điều bạn đang băn khoăn",
    lead: "Đặt một câu hỏi, chọn trải bài một lá hoặc ba lá, rồi đọc luận giải dựa trên ý nghĩa của từng lá.",
    cta: "Bắt đầu hành trình Tarot",
  },
} as const;
