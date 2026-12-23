// Implements: FR-UI-007, FR-UI-008, FR-READ-012 — chuỗi giao diện tiếng Việt cho trang kết quả trải bài
// (câu hỏi, lá, các phần luận giải, trạng thái luận giải). Chỉ chuỗi, không có domain logic.

export const resultText = {
  metaTitle: "Kết quả trải bài",
  title: "Kết quả trải bài",
  loading: "Đang tải lần trải bài…",
  sections: {
    question: "Câu hỏi của bạn",
    cards: "Các lá bài",
    cardMeanings: "Ý nghĩa từng lá",
    overview: "Tổng quan",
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
    aiMeaning: "Luận giải cho câu hỏi của bạn",
  },
  emptyList: "Không có nội dung cho phần này.",
  aiDisclaimerLabel: "Lưu ý từ luận giải:",
  status: {
    interpreting: "Đang luận giải các lá bài của bạn… Các lá đã rút vẫn ở trên, bạn có thể đọc trước.",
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
} as const;
