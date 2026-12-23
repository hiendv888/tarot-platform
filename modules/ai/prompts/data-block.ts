// Implements: FR-READ-007, FR-READ-017, FR-READ-020
// Hàm dựng khối dữ liệu dùng chung cho các prompt. Mọi nội dung động (câu hỏi, bối cảnh, history, nội dung AI cũ,
// dữ liệu lá) đi qua escape: `<`/`>` → `‹`/`›` để không mở/đóng được thẻ giả (R11, DESIGN §5).
import type { FollowUpCard, PromptMessage } from "@/modules/ai/types";

export function escapeData(text: string): string {
  return text.replace(/</g, "‹").replace(/>/g, "›");
}

/** Giá trị thuộc tính: escape thêm dấu nháy kép để không thoát khỏi thuộc tính. */
export function escapeAttr(text: string): string {
  return escapeData(text).replace(/"/g, "”");
}

/** Khối dữ liệu tuỳ chọn `<tag>` / nội dung đã escape / `</tag>`; nội dung rỗng hoặc chỉ khoảng trắng ⇒ không có khối. */
export function optionalBlock(tag: string, text: string | null | undefined): string[] {
  if (!text || text.trim() === "") return [];
  return [`<${tag}>`, escapeData(text), `</${tag}>`];
}

export const ORIENTATION_LABELS = { upright: "Xuôi", reversed: "Ngược" } as const;

/** Thẻ mở của một lá: `<card index=".." name_en=".." ... orientation="..">` (FakeProvider đọc định dạng này). */
export function cardOpenTag(card: FollowUpCard, index: number, selfClosing = false): string {
  const attrs = [
    `index="${index + 1}"`,
    `name_en="${escapeAttr(card.nameEn)}"`,
    `name_vi="${escapeAttr(card.nameVi)}"`,
    `position="${escapeAttr(card.position)}"`,
    `position_label="${escapeAttr(card.positionLabel)}"`,
    `orientation="${card.orientation}"`,
    `orientation_label="${ORIENTATION_LABELS[card.orientation]}"`,
  ];
  return `<card ${attrs.join(" ")}${selfClosing ? " /" : ""}>`;
}

const isoDate = (d: Date) => (Number.isNaN(d.getTime()) ? "unknown" : d.toISOString().slice(0, 10));

/** Một tin nhắn history; nội dung đã được context builder cắt độ dài. */
export function messageLine(message: PromptMessage): string {
  return `<message role="${message.role}" date="${isoDate(message.createdAt)}">${escapeData(message.content)}</message>`;
}
