// Implements: FR-HIST-007, FR-HIST-009, FR-SEC-005, FR-UI-015 — logic thuần của trang lịch sử: ngày giờ theo Asia/Ho_Chi_Minh
// (không phụ thuộc múi giờ máy chạy — server render và trình duyệt cho cùng chuỗi, không lệch hydrate), trích câu
// hỏi 80 ký tự, nhãn trạng thái, gộp trang "Tải thêm", bỏ mục đã xoá, xác nhận "XOA".
import type { ReadingStatus } from "@/components/reading/api-client";
import { historyText } from "@/lib/i18n/history";

export { historyQueryString } from "@/components/reading/api-client";

export const VN_TIME_ZONE = "Asia/Ho_Chi_Minh";
export const QUESTION_EXCERPT_MAX = 80;
export const DELETE_ALL_CONFIRM_TEXT = "XOA";

const DATE_TIME = new Intl.DateTimeFormat("vi-VN", {
  timeZone: VN_TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "dd/mm/yyyy hh:mm" theo giờ Việt Nam; chuỗi ngày không hợp lệ ⇒ "". Ghép từ parts để mọi engine cho cùng thứ tự. */
export function formatReadingDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const parts: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
  for (const part of DATE_TIME.formatToParts(date)) parts[part.type] = part.value;
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}

/** Trích tối đa `max` ký tự (code point, kể cả "…"), gộp xuống dòng và khoảng trắng thừa. */
export function questionExcerpt(text: string, max: number = QUESTION_EXCERPT_MAX): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  const chars = Array.from(normalized);
  if (chars.length <= max) return normalized;
  return `${chars.slice(0, max - 1).join("").trimEnd()}…`;
}

export function statusLabel(status: ReadingStatus): string {
  return historyText.status[status];
}

/** Gộp trang kế tiếp vào danh sách đang hiển thị, bỏ mục trùng id (dữ liệu đổi giữa hai lần tải). */
export function appendPage<T extends { id: string }>(current: readonly T[], next: readonly T[]): T[] {
  const seen = new Set(current.map((item) => item.id));
  return [...current, ...next.filter((item) => !seen.has(item.id))];
}

export function removeReading<T extends { id: string }>(items: readonly T[], id: string): T[] {
  return items.filter((item) => item.id !== id);
}

export function canConfirmDeleteAll(typed: string): boolean {
  return typed.trim() === DELETE_ALL_CONFIRM_TEXT;
}

/** Từ số lá này, thumbnail trong mục lịch sử thu nhỏ (spread chuyên sâu tới 10 lá) — FR-UI-015. */
export const COMPACT_THUMBS_FROM = 4;
export type ThumbDensity = "regular" | "compact";

/** Implements: FR-UI-015 — 1–3 lá giữ cỡ thumbnail cũ; từ 4 lá thu nhỏ để 10 lá xuống dòng gọn ở 320 px. */
export function thumbDensity(count: number): ThumbDensity {
  return count >= COMPACT_THUMBS_FROM ? "compact" : "regular";
}
