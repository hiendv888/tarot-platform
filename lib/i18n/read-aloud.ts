// Implements: FR-UI-016 — chuỗi giao diện tiếng Việt cho "Nghe luận giải" (đọc to bằng giọng của trình duyệt). Chỉ
// chuỗi, không có domain logic.

const NO_LOCAL_VOICE = "Máy bạn chưa có giọng đọc tiếng Việt cài sẵn nên chưa nghe được luận giải.";

export const readAloudText = {
  groupLabel: "Đọc to phần luận giải",
  start: "Nghe luận giải",
  pause: "Tạm dừng",
  resume: "Tiếp tục",
  stop: "Dừng",
  status: {
    speaking: (part: number, total: number) => `Đang đọc phần ${part}/${total}…`,
    paused: (part: number, total: number) => `Đã tạm dừng ở phần ${part}/${total}.`,
    done: "Đã đọc xong phần luận giải.",
    stopped: "Đã dừng đọc.",
    failed: "Trình duyệt chưa phát được giọng đọc. Bạn có thể thử lại.",
    noVoice: NO_LOCAL_VOICE,
  },
  noVietnameseVoice: NO_LOCAL_VOICE,
} as const;
