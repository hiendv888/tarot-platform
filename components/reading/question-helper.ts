// Implements: FR-UI-012 — hỗ trợ đặt câu hỏi ở /reading/new: câu hỏi mẫu theo chủ đề và gợi ý câu hỏi mở.
// Heuristic thuần, tất định, chạy trên text người dùng đang gõ ở trình duyệt: không gọi AI, không gửi đi, không log (R5),
// và không chặn submit — chỉ là gợi ý. Lọc khủng hoảng vẫn do server làm (R4).
import type { Topic } from "@/components/reading/draft";
import { vi } from "@/lib/i18n/vi";

/** Câu hỏi (sau trim, NFC) ngắn hơn ngưỡng này ⇒ gợi ý thêm chi tiết/bối cảnh. */
export const OPEN_QUESTION_MIN_LENGTH = 20;

/** `short`: câu hỏi quá ngắn; `closed`: câu hỏi dạng có/không. */
export type OpenQuestionHint = "short" | "closed";

/** Ký tự thuộc một từ (chữ, dấu tổ hợp, số) — `\b` của JS không hiểu chữ tiếng Việt có dấu. */
const WORD_CHAR = "[\\p{L}\\p{M}\\p{N}]";

/** "có nên …" ở bất kỳ đâu: người hỏi xin một quyết định có/không. */
const SHOULD_I = new RegExp(`(?<!${WORD_CHAR})có\\s+nên(?!${WORD_CHAR})`, "u");

/**
 * Câu kết thúc bằng "không"/"chưa" — gồm "có … không", "liệu … không", "phải không", "đúng không", "được không",
 * "hay không", "… chưa" — kể cả cách gõ tắt/không dấu ("ko", "khong", "hông"), có thể kèm tiểu từ cuối câu ("ạ",
 * "nhỉ"…) và dấu câu. Chỉ xét cuối câu: "không" giữa câu thường là phủ định hoặc từ ghép ("không khí", "không gian").
 */
const CLOSED_ENDING = new RegExp(
  `(?<!${WORD_CHAR})(?:không|khong|hông|ko|chưa)(?:\\s+(?:ạ|nhỉ|nhể|nhé|nha|vậy|thế|hả|ta))*[\\s\\p{P}]*$`,
  "u",
);

/** 3 câu hỏi mẫu (mở) của chủ đề. */
export function sampleQuestionsFor(topic: Topic): readonly string[] {
  return vi.readingNew.form.sampleQuestions[topic];
}

/**
 * Gợi ý cho câu hỏi đang gõ, hoặc `null` khi không cần gợi ý (kể cả ô trống — lỗi rỗng do validate lo).
 * So khớp sau khi chuẩn hoá NFC (bộ gõ có thể sinh chữ tổ hợp NFD) và không phân biệt hoa thường.
 * Câu vừa ngắn vừa có/không ⇒ `closed` (gợi ý cụ thể hơn).
 */
export function openQuestionHint(question: string): OpenQuestionHint | null {
  const text = question.normalize("NFC").trim().toLowerCase();
  if (text.length === 0) return null;
  if (SHOULD_I.test(text) || CLOSED_ENDING.test(text)) return "closed";
  return text.length < OPEN_QUESTION_MIN_LENGTH ? "short" : null;
}
