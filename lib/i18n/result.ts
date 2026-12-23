// Implements: FR-UI-007, FR-UI-008, FR-READ-012, FR-READ-021, FR-UI-012, FR-UI-017 — chuỗi giao diện tiếng Việt cho trang kết quả
// trải bài (câu hỏi, lá, các phần luận giải, vùng thu gọn, trạng thái luận giải). Chỉ chuỗi, không có domain logic.

export const resultText = {
  metaTitle: "Kết quả trải bài",
  title: "Kết quả trải bài",
  loading: "Đang tải lần trải bài…",
  sections: {
    question: "Câu hỏi của bạn",
    cards: "Các lá bài",
    /** `summary` — mở sẵn ở đầu phần luận giải (FR-UI-017). */
    mainMessage: "Thông điệp chính",
    cardMeanings: "Ý nghĩa từng lá",
    opportunities: "Cơ hội",
    challenges: "Thách thức",
    advice: "Lời khuyên",
    reflection: "Câu hỏi suy ngẫm",
  },
  meta: {
    topic: "Chủ đề",
    spread: "Kiểu trải bài",
    date: "Thời gian",
    daily: "Lá bài hôm nay",
  },
  card: {
    keywords: "Từ khoá",
    deckMeaning: "Ý nghĩa theo bộ bài",
    deckMeaningToggle: "Xem ý nghĩa lá theo bộ bài",
    aiMeaning: "Luận giải cho câu hỏi của bạn",
    /** Mở phần còn lại của phân tích một lá — câu đầu (ý chính) luôn hiện sẵn (FR-UI-017). */
    readMore: "Đọc thêm",
    /** Phần chỉ dành cho trình đọc màn hình, nối sau "Đọc thêm" để mỗi nút có tên riêng. */
    readMoreLabel: (card: string, position: string) => `phân tích lá ${card}, vị trí ${position}`,
  },
  /** Vùng thu gọn gom câu chuyện của trải bài, cơ hội, thách thức, câu hỏi suy ngẫm (FR-UI-017). */
  more: {
    toggle: "Xem thêm",
    hint: "Câu chuyện của trải bài, cơ hội, thách thức và câu hỏi suy ngẫm",
  },
  /** Bối cảnh người dùng nhập khi đặt câu hỏi (FR-UI-012), hiển thị dưới câu hỏi. */
  contextLabel: "Bối cảnh bạn chia sẻ",
  /** Tiêu đề phần `overall_interpretation` (FR-READ-021) — nằm trong vùng "Xem thêm" (FR-UI-017). */
  story: "Câu chuyện của trải bài",
  emptyList: "Không có nội dung cho phần này.",
  status: {
    interpreting: "Đang luận giải các lá bài của bạn… Các lá đã rút vẫn ở trên, bạn có thể đọc trước.",
    /** Spread chuyên sâu (FR-UI-014): luận giải dài hơn. */
    interpretingDeep:
      "Đang luận giải các lá bài của bạn… Trải bài chuyên sâu có thể mất tới một phút. Các lá đã rút vẫn ở trên, bạn có thể đọc trước.",
    ready: "Luận giải đã sẵn sàng.",
    stopped: "Luận giải chưa hoàn tất.",
  },
  failures: {
    generic: {
      title: "Chưa luận giải được",
      body: "Đã có lỗi khi luận giải. Các lá bài của bạn vẫn giữ nguyên, bạn có thể thử lại.",
    },
    authError: {
      title: "Luận giải tạm gián đoạn",
      body: "Dịch vụ luận giải đang gặp sự cố. Các lá bài của bạn vẫn giữ nguyên, hãy thử lại sau.",
    },
    pollTimeout: {
      title: "Luận giải đang lâu hơn dự kiến",
      body: "Bạn có thể thử lại — các lá bài của bạn vẫn giữ nguyên.",
    },
    rateLimited: {
      title: "Bạn thao tác hơi nhanh",
      body: "Hãy đợi một chút rồi thử lại.",
      retryIn: (minutes: number) => `Bạn có thể thử lại sau khoảng ${minutes} phút.`,
    },
    dailyCap: {
      title: "Hệ thống đã đạt giới hạn luận giải hôm nay",
      body: "Các lá bài của bạn vẫn được lưu. Hãy quay lại vào ngày mai để xem luận giải.",
    },
    quotaExceeded: {
      title: "Bạn đã dùng hết lượt luận giải hôm nay",
      body: "Các lá bài của bạn vẫn được lưu. Hãy quay lại vào ngày mai để xem luận giải.",
    },
    retryLimit: {
      title: "Đã hết lượt thử lại",
      body: "Lần trải bài này đã thử luận giải nhiều lần nhưng chưa thành công. Bạn có thể bắt đầu một lần trải bài mới.",
    },
    notFound: {
      title: "Không tìm thấy lần trải bài",
      body: "Lần trải bài này có thể đã bị xoá.",
    },
    unavailable: {
      title: "Tính năng luận giải chưa sẵn sàng",
      body: "Các lá bài và ý nghĩa của chúng vẫn ở đây. Hãy quay lại sau để xem luận giải.",
    },
  },
  retry: "Thử lại",
  newReading: "Trải bài mới",
  followUp: {
    title: "Hỏi tiếp",
    lead: "Hỏi thêm về chính lần trải bài này, trên đúng các lá đã rút.",
    loading: "Đang tải phần hỏi tiếp…",
    loadError: "Chưa tải được phần hỏi tiếp.",
    remaining: (left: number, limit: number) => `Còn ${left}/${limit} lượt hỏi tiếp`,
    you: "Bạn",
    reader: "Luận giải",
    inputLabel: "Câu hỏi tiếp của bạn",
    placeholder: "Ví dụ: Mình nên bắt đầu từ việc gì trước?",
    counter: (n: number, max: number) => `${n}/${max}`,
    tooLong: (max: number) => `Câu hỏi tối đa ${max} ký tự.`,
    send: "Gửi",
    sending: "Đang trả lời…",
    resend: "Gửi lại",
    dismiss: "Bỏ câu hỏi này",
    limitReached: (limit: number) => `Bạn đã dùng hết ${limit} lượt hỏi tiếp cho lần trải bài này.`,
    notCompleted: "Lần trải bài này chưa có luận giải nên chưa thể hỏi tiếp.",
    errors: {
      generic: "Chưa nhận được câu trả lời. Bạn có thể gửi lại.",
      rateLimited: "Bạn hỏi hơi nhanh. Hãy đợi một chút rồi gửi lại.",
      quotaExceeded: "Bạn đã dùng hết lượt luận giải hôm nay. Hãy quay lại vào ngày mai.",
      dailyCap: "Hệ thống đã đạt giới hạn luận giải hôm nay. Vui lòng quay lại vào ngày mai.",
      unavailable: "Tính năng hỏi tiếp chưa sẵn sàng.",
      validation: "Câu hỏi cần từ 1 đến 500 ký tự.",
      notFound: "Không tìm thấy lần trải bài này.",
    },
  },
} as const;
