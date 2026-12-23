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
    intro: "Một không gian yên tĩnh để đặt câu hỏi, rút bài và lắng nghe chính mình. Mỗi lá bài đến với bạn một cách ngẫu nhiên, mang theo một thông điệp để bạn chiêm nghiệm.",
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
  /** Công tắc "Giảm chuyển động" (FR-UI-006, FR-USER-007). */
  motion: {
    label: "Giảm chuyển động",
    description: "Tắt hạt sáng, hiệu ứng phát sáng và hiệu ứng lật bài; lá bài hiện mặt ngay.",
    on: "Bật",
    off: "Tắt",
    system: "Thiết bị của bạn đang bật giảm chuyển động, nên hiệu ứng đã được tắt sẵn.",
    storageBlocked:
      "Trình duyệt đang chặn lưu cài đặt cho trang này nên chưa đổi được. Bạn có thể bật giảm chuyển động trong cài đặt của thiết bị.",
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
  /** Nhãn chủ đề — khoá trùng mã `topic` của API (FR-DRAW-005). */
  topics: {
    love: "Tình yêu",
    career: "Công việc",
    finance: "Tài chính",
    family: "Gia đình",
    general: "Tổng quan",
  },
  /** Nhãn spread và vị trí — khoá trùng mã `spread_type`/`position` (FR-DRAW-001). */
  spreads: {
    one_card: { name: "Một lá", description: "Một thông điệp ngắn, tập trung cho câu hỏi của bạn." },
    three_cards: { name: "Ba lá", description: "Quá khứ, hiện tại và tương lai của vấn đề." },
    week_ahead: { name: "Nhịp tuần", description: "Chủ đề và trọng tâm cho tuần sắp tới." },
    five_cards: { name: "Năm lá", description: "Tình hình, trở ngại, tác động bên ngoài, lời khuyên và kết quả tiềm năng." },
    crossroads: { name: "Ngã rẽ", description: "Hai hướng lựa chọn và cái giá của mỗi bên." },
    untangle: { name: "Gỡ rối", description: "Biểu hiện, gốc rễ, điều đang níu giữ và cách thử gỡ." },
    relationship: { name: "Hai người", description: "Hai phía và điều ở giữa trong một mối quan hệ." },
    celtic_cross: { name: "Thập tự Celtic", description: "Toàn cảnh một vấn đề lớn qua mười góc nhìn." },
  },
  positions: {
    message: "Thông điệp",
    past: "Quá khứ",
    present: "Hiện tại",
    future: "Tương lai",
  },
  readingNew: {
    metaTitle: "Bắt đầu trải bài",
    prepare: {
      title: "Chuẩn bị năng lượng",
      lead: "Dành vài nhịp thở để lắng lại. Khi đã sẵn sàng, bạn có thể đặt câu hỏi ngay.",
      ready: "Tôi đã sẵn sàng",
      skip: "Bỏ qua",
    },
    breathing: {
      rhythm: "Hít vào 4 giây, giữ 4 giây, thở ra 6 giây. Trong lúc thở, hãy nghĩ về điều bạn muốn hỏi.",
      inhale: "Hít vào",
      hold: "Giữ hơi",
      exhale: "Thở ra",
      focus: "Nghĩ về điều bạn muốn hỏi",
    },
    form: {
      title: "Bạn muốn hỏi điều gì?",
      lead: "Một câu hỏi rõ ràng, hướng về điều bạn có thể hiểu hoặc thay đổi, sẽ cho luận giải hữu ích hơn.",
      questionLabel: "Câu hỏi của bạn",
      questionHint: "Ví dụ: Mình nên chú ý điều gì trong công việc tháng này?",
      topicLegend: "Chủ đề",
      submit: "Tiếp tục chọn trải bài",
      errors: {
        empty: "Hãy nhập câu hỏi của bạn.",
        too_short: "Câu hỏi cần ít nhất 3 ký tự.",
        too_long: "Câu hỏi tối đa 500 ký tự. Hãy rút gọn một chút.",
        topic: "Hãy chọn một chủ đề.",
        storage:
          "Trình duyệt đang chặn lưu tạm dữ liệu nên chưa thể tiếp tục. Hãy cho phép lưu trữ cho trang này (hoặc thoát chế độ riêng tư) rồi thử lại.",
      },
    },
  },
} as const;
