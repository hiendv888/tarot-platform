// Implements: FR-UI-017, FR-READ-024 — tách "ý chính" của một phân tích lá: câu đầu (FR-READ-024 quy ước câu đầu đứng riêng
// được) mở sẵn trên trang kết quả, phần còn lại thu gọn sau "Đọc thêm". Logic thuần, không phụ thuộc prompt version nên
// áp được cho mọi reading đã lưu (v2/v3/v4). Nguyên tắc: thà không tách (ý chính dài hơn) còn hơn cắt nhầm giữa câu.
//
// Ranh giới câu:
//   - dấu kết câu `.` `!` `?` `…` (một hoặc nhiều, gồm "..."), có thể kèm ngoặc/nháy đóng, rồi khoảng trắng, rồi một chữ
//     HOA (có thể sau ngoặc/nháy mở) — chữ thường theo sau nghĩa là câu còn tiếp ("chờ đợi… nhưng");
//   - xuống dòng (dòng mới là ranh giới cứng, có hay không có dấu kết câu).
// Không phải ranh giới: dấu chấm không có khoảng trắng theo sau (số thập phân "1.5", "1.000.000", "TP.HCM"); dấu chấm sau
// viết tắt hay gặp ("TP.", "PGS.", "ThS.", "v.v.", "Th.S.", "Q.", chữ cái đầu tên "J."). Câu đầu ngắn hơn
// `MIN_LEAD_LENGTH` ký tự thì gộp câu tiếp. Không có ranh giới nào hợp lệ ⇒ cả đoạn là ý chính, `rest` rỗng.

/** Ý chính ngắn hơn chừng này ký tự (code point, NFC) thì chưa đứng riêng được — gộp thêm câu tiếp theo. */
export const MIN_LEAD_LENGTH = 25;

export type LeadSplit = {
  /** Ý chính — hiển thị mở sẵn. */
  lead: string;
  /** Phần còn lại — thu gọn; rỗng khi không tách được. */
  rest: string;
};

// Cụm kết câu (kèm ngoặc/nháy đóng) tuỳ chọn + một đoạn khoảng trắng. Mỗi đoạn khoảng trắng là một ứng viên ranh giới.
const CANDIDATE = /([.!?…]+["'”’»)\]]*)?(\s+)/gu;
// Câu tiếp theo mở đầu bằng chữ hoa, có thể sau ngoặc/nháy mở.
const NEXT_SENTENCE_START = /^["'“‘«(\[]?\p{Lu}/u;
const OPENING_PUNCTUATION = /^["'“‘«(\[]+/u;
const LINE_BREAK = /[\r\n\u2028\u2029]/u;
// Viết tắt hay gặp trong văn tiếng Việt (so khớp chữ thường, bỏ dấu chấm cuối).
const ABBREVIATIONS = new Set([
  "tp",
  "tx",
  "tt",
  "ts",
  "ths",
  "pgs",
  "gs",
  "bs",
  "ks",
  "cn",
  "vd",
  "tr",
  "mr",
  "mrs",
  "ms",
  "dr",
  "st",
]);

/** Từ đứng ngay trước dấu chấm có phải viết tắt (không phải hết câu) không. */
function isAbbreviation(textBeforeDot: string): boolean {
  const token = (textBeforeDot.match(/\S+$/u)?.[0] ?? "").replace(OPENING_PUNCTUATION, "");
  if (!token) return false;
  if (ABBREVIATIONS.has(token.toLowerCase())) return true;
  // Chấm giữa các chữ cái: "v.v", "Th.S", "PGS.TS", "T.Ư" — gần như luôn là viết tắt.
  if (/\p{L}\.\p{L}/u.test(token)) return true;
  // Một chữ hoa đứng riêng: chữ cái đầu tên ("J. K. Rowling"), "Q." (quận), "P." (phường).
  return /^\p{Lu}$/u.test(token);
}

function charCount(text: string): number {
  return Array.from(text).length;
}

/** Tách ý chính (câu đầu, gộp câu tiếp nếu quá ngắn) khỏi phần còn lại của một phân tích lá. */
export function splitLeadSentence(text: string): LeadSplit {
  const source = text.normalize("NFC").trim();
  for (const match of source.matchAll(CANDIDATE)) {
    const terminator = match[1] ?? "";
    const whitespace = match[2];
    const start = match.index;
    const leadEnd = start + terminator.length;
    const restStart = leadEnd + whitespace.length;
    if (!isBoundary(source, start, terminator, whitespace, restStart)) continue;
    const lead = source.slice(0, leadEnd).trim();
    if (charCount(lead) < MIN_LEAD_LENGTH) continue;
    return { lead, rest: source.slice(restStart).trim() };
  }
  return { lead: source, rest: "" };
}

function isBoundary(source: string, start: number, terminator: string, whitespace: string, restStart: number): boolean {
  if (LINE_BREAK.test(whitespace)) return start > 0;
  if (!terminator) return false;
  if (!NEXT_SENTENCE_START.test(source.slice(restStart))) return false;
  const marks = terminator.replace(/["'”’»)\]]+$/u, "");
  return !(marks === "." && isAbbreviation(source.slice(0, start)));
}
