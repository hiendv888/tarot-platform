// Implements: FR-UI-014, FR-UI-015 — chuỗi giao diện tiếng Việt cho trải bài chuyên sâu: chọn spread theo hai nhóm,
// "Rút ngẫu nhiên tất cả" và bố cục vị trí trên trang kết quả (chỉ chuỗi, không có domain logic). Tên, mục đích và
// mô tả vị trí của từng spread nằm ở SPREAD_CONFIG (modules/reading/spread-config.ts), không lặp lại ở đây.
import type { SpreadGroup } from "@/modules/reading/spread-config";

export const spreadPickerText = {
  label: "Kiểu trải bài",
  groups: {
    quick: "Nhanh",
    deep: "Chuyên sâu",
  } satisfies Record<SpreadGroup, string>,
  cardCount: (n: number) => `${n} lá`,
  positionsToggle: "Xem các vị trí",
  /** Phần đọc thêm cho trình đọc màn hình, để tám nút "Xem các vị trí" phân biệt được với nhau. */
  positionsOf: (spread: string) => ` của trải bài ${spread}`,
  deepNote: "Luận giải dài hơn, có thể mất 30–60 giây.",
} as const;

export const drawAllText = {
  label: "Rút ngẫu nhiên tất cả",
} as const;

export const spreadLayoutText = {
  listLabel: (spread: string) => `Các vị trí trong trải bài ${spread}`,
  crossLabel: "Chữ thập",
  staffLabel: "Cột bên phải",
} as const;
