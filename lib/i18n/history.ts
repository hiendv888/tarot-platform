// Implements: FR-HIST-007, FR-HIST-009, FR-SEC-005, FR-UI-006 — chuỗi giao diện tiếng Việt cho trang lịch sử, hộp
// thoại xoá, mục "Cài đặt hiển thị" và mục "Dữ liệu của tôi". Chỉ chuỗi, không có domain logic.

export const historyText = {
  metaTitle: "Lịch sử trải bài",
  detailMetaTitle: "Chi tiết lần trải bài",
  title: "Lịch sử trải bài",
  lead: "Các lần trải bài được lưu trên máy chủ, gắn với trình duyệt này. Chỉ bạn xem được.",
  loading: "Đang tải lịch sử…",
  filters: {
    label: "Lọc và sắp xếp",
    topic: "Chủ đề",
    allTopics: "Tất cả chủ đề",
    order: "Sắp xếp",
    newest: "Mới nhất",
    oldest: "Cũ nhất",
  },
  status: {
    pending: "Chưa luận giải",
    interpreting: "Đang luận giải",
    completed: "Đã luận giải",
    failed: "Luận giải lỗi",
    blocked_safety: "Đã dừng",
  },
  item: {
    cards: "Các lá",
    view: "Xem chi tiết",
    delete: "Xoá",
    daily: "Lá bài hôm nay",
  },
  loadMore: "Tải thêm",
  updating: "Đang cập nhật danh sách…",
  listError: {
    title: "Chưa tải được lịch sử",
    body: "Kiểm tra kết nối mạng rồi thử lại.",
    retry: "Thử lại",
  },
  empty: {
    title: "Bạn chưa có lần trải bài nào",
    body: "Khi bạn trải bài, kết quả sẽ được lưu ở đây để xem lại.",
    cta: "Bắt đầu trải bài",
  },
  emptyFiltered: {
    title: "Không có lần trải bài nào cho chủ đề này",
    clear: "Xem tất cả chủ đề",
  },
  deleteOne: {
    title: "Xoá lần trải bài này?",
    body: "Câu hỏi, các lá, luận giải và phần hỏi tiếp sẽ bị xoá vĩnh viễn. Không thể hoàn tác.",
    cancel: "Huỷ",
    confirm: "Xoá",
    error: "Chưa xoá được. Bạn có thể thử lại.",
    done: "Đã xoá lần trải bài.",
  },
  settings: {
    title: "Cài đặt hiển thị",
  },
  myData: {
    title: "Dữ liệu của tôi",
    body: "Câu hỏi, lá bài, luận giải và phần hỏi tiếp được lưu gắn với trình duyệt này. Bạn có thể xoá toàn bộ bất cứ lúc nào.",
    deleteAll: "Xoá toàn bộ dữ liệu",
  },
  deleteAll: {
    title: "Xoá toàn bộ dữ liệu?",
    body: "Mọi lần trải bài, luận giải và phần hỏi tiếp của trình duyệt này sẽ bị xoá vĩnh viễn. Không thể hoàn tác.",
    inputLabel: (text: string) => `Gõ ${text} để xác nhận`,
    cancel: "Huỷ",
    confirm: "Xoá vĩnh viễn",
    error: "Chưa xoá được dữ liệu. Bạn có thể thử lại.",
  },
} as const;
