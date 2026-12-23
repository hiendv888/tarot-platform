// Implements: FR-UI-005, FR-UI-009, FR-UI-011, FR-UI-012, FR-UI-014 — chuỗi giao diện tiếng Việt cho bước chọn trải bài, bốc lá,
// lật lá và màn hình hỗ trợ khủng hoảng (chỉ chuỗi, không có domain logic).

export const readingSpreadText = {
  metaTitle: "Chọn trải bài",
  loading: "Đang chuẩn bị bàn trải bài…",
  noDraft: {
    title: "Bạn chưa đặt câu hỏi",
    body: "Hãy đặt câu hỏi và chọn chủ đề trước khi rút bài.",
    cta: "Đặt câu hỏi",
  },
  summary: {
    question: "Câu hỏi của bạn",
    context: "Bối cảnh",
    topic: "Chủ đề",
    edit: "Sửa câu hỏi",
  },
  choose: {
    title: "Chọn kiểu trải bài",
    lead: "Trải bài nhanh cho một câu hỏi gọn, hoặc trải bài chuyên sâu khi vấn đề có nhiều lớp cần nhìn kỹ.",
    cardCount: (n: number) => `${n} lá`,
    /** Thanh tiếp tục dưới danh sách spread (FR-UI-014). */
    selected: (spread: string, n: number) => `Đã chọn: ${spread} · ${n} lá`,
    none: "Chọn một kiểu trải bài để tiếp tục.",
    continue: "Tiếp tục chọn lá",
  },
  pick: {
    title: "Chọn lá bài",
    lead: (n: number) => `Hít thở chậm, nghĩ về câu hỏi của bạn rồi chọn ${n} lá từ bộ bài úp.`,
    progress: (picked: number, required: number) => `Đã chọn ${picked}/${required} lá`,
    deckLabel: "Bộ bài úp",
    slotsLabel: "Các lá bạn đã chọn",
    cardLabel: (n: number) => `Lá bài số ${n}`,
    selected: "Đã chọn",
    empty: "Chưa chọn",
    changeSpread: "Đổi kiểu trải bài",
    drawing: "Đang rút bài…",
  },
  reveal: {
    title: "Lá bài của bạn",
    flipping: "Đang lật bài…",
    done: "Các lá đã được lật. Đang chuyển tới phần luận giải…",
    faceDown: (position: string) => `Lá úp, vị trí ${position}`,
    position: "vị trí",
    cta: "Xem luận giải",
  },
  orientation: {
    upright: "Xuôi",
    reversed: "Ngược",
  },
  skipAnimation: "Bỏ qua hiệu ứng",
  errors: {
    validation: {
      title: "Câu hỏi chưa hợp lệ",
      body: "Hãy kiểm tra lại câu hỏi và chủ đề.",
      cta: "Sửa câu hỏi",
    },
    rateLimited: {
      title: "Bạn đã trải bài nhiều lần trong giờ qua",
      body: "Hãy nghỉ một chút để suy ngẫm về các lá đã rút, rồi quay lại sau.",
      retryIn: (minutes: number) => `Bạn có thể trải bài tiếp sau khoảng ${minutes} phút.`,
    },
    deckUnavailable: {
      title: "Bộ bài tạm thời chưa sẵn sàng",
      body: "Lá bài chưa thể rút lúc này. Bạn hãy thử lại sau ít phút.",
    },
    network: {
      title: "Không kết nối được",
      body: "Kiểm tra kết nối mạng của bạn rồi thử lại.",
    },
    timeout: {
      title: "Phản hồi đang chậm hơn thường lệ",
      body: "Yêu cầu rút bài chưa hoàn tất. Bạn có thể thử lại.",
    },
    generic: {
      title: "Chưa rút được bài",
      body: "Đã có lỗi khi rút bài. Bạn có thể thử lại.",
    },
    retry: "Thử lại",
  },
  support: {
    title: "Bạn không phải đối mặt một mình",
    resourcesLabel: "Kênh hỗ trợ",
    call: "Gọi",
    home: "Quay về trang chủ",
  },
} as const;
