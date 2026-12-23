// Implements: FR-READ-005, FR-READ-006, FR-READ-008
// Tên lá trong văn bản tự do. Hai việc, cùng một bộ so khớp tên:
//   1. Che tên lá của reading KHÁC trong history trước khi vào <previous_context> (FR-READ-005: prompt
//      không chứa tên lá nào ngoài các lá đã rút; FR-READ-006: history lấy từ mọi reading khác).
//   2. Tìm tên lá (tiếng Anh, và tiếng Việt dạng Title Case — review fix 2026-12-23) ngoài tập đã rút trong free
//      text của output LLM (FR-READ-008, output-validator).
// Thuần, không I/O, không log (R5). So khớp trọn tên: hai đầu không dính chữ/số (Unicode), khoảng trắng giữa
// các chữ của tên co giãn được, tên dài thử trước (The Hanged Man thắng Hanged Man).

/** Phần của một lá cần cho việc so khớp tên — khớp `TarotCard` của DECK và `PromptCard` của READ. */
export type CardNames = { nameEn: string; nameVi: string };

/** Thay cho tên lá tiếng Anh của reading khác: "The Tower ngược" → "một lá bài khác ngược". */
export const FOREIGN_CARD_PLACEHOLDER = "một lá bài khác";
/** Thay cho phần tên sau chữ "lá": "lá Tòa Tháp" → "lá bài khác". */
const AFTER_LA_PLACEHOLDER = "bài khác";

const NOT_WORD_BEFORE = "(?<![\\p{L}\\p{N}_])";
const NOT_WORD_AFTER = "(?![\\p{L}\\p{N}_])";

const nfc = (s: string) => s.normalize("NFC");
const words = (s: string) => nfc(s).trim().split(/\s+/).filter(Boolean);
/** Khoá so sánh: NFC, gộp khoảng trắng, chữ thường. */
const keyOf = (s: string) => words(s).join(" ").toLowerCase();
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Mẫu regex của một tên: các chữ nối bằng `\s+`. */
const namePattern = (s: string) => words(s).map(escapeRegex).join("\\s+");

function alternation(names: Iterable<string>): string {
  return [...new Set(names)]
    .sort((a, b) => b.length - a.length || a.localeCompare(b))
    .map(namePattern)
    .join("|");
}

/** Tên tiếng Anh đầy đủ + dạng bỏ "The " khi phần còn lại vẫn từ hai chữ trở lên (High Priestess, Hanged Man). */
function englishForms(nameEn: string): string[] {
  const w = words(nameEn);
  const forms = [w.join(" ")];
  if (w.length >= 3 && w[0].toLowerCase() === "the") forms.push(w.slice(1).join(" "));
  return forms;
}

function ownKeys(drawn: Pick<CardNames, "nameEn">[]): Set<string> {
  return new Set(drawn.map((c) => keyOf(c.nameEn)));
}

/**
 * Dựng hàm che tên lá ngoài `drawn` cho history. Tên tiếng Anh: không phân biệt hoa/thường, mọi vị trí.
 * Tên tiếng Việt (từ hai chữ trở lên): chỉ khi đứng sau chữ "lá", để không đụng cụm từ thường
 * ("thế giới", "công lý"). Tên của lá đã rút được so khớp cùng lúc và giữ nguyên, nên "lá Hoàng Hậu Cốc"
 * (lá đã rút) không bị cắt thành "lá bài khác Cốc" bởi tên ngắn hơn "Hoàng Hậu".
 */
export function createHistoryRedactor(deck: CardNames[], drawn: CardNames[]): (text: string) => string {
  const own = ownKeys(drawn);
  const cards = [...deck, ...drawn];
  // key của từng dạng tên tiếng Anh → key nameEn của lá (regex chạy cờ `i`, nên key chữ thường dùng được).
  const enCard = new Map<string, string>();
  for (const c of cards) for (const form of englishForms(c.nameEn)) enCard.set(keyOf(form), keyOf(c.nameEn));

  const ownVi = new Set(drawn.map((c) => keyOf(c.nameVi)));
  for (const card of deck) if (own.has(keyOf(card.nameEn))) ownVi.add(keyOf(card.nameVi));
  const viNames = cards.map((c) => keyOf(c.nameVi)).filter((n) => n.includes(" "));

  const en =
    enCard.size > 0
      ? new RegExp(`${NOT_WORD_BEFORE}(?:(lá)\\s+)?(${alternation(enCard.keys())})${NOT_WORD_AFTER}`, "giu")
      : null;
  const vi =
    viNames.length > 0
      ? new RegExp(`${NOT_WORD_BEFORE}(lá)\\s+(${alternation(viNames)})${NOT_WORD_AFTER}`, "giu")
      : null;

  return (text: string): string => {
    let out = nfc(text);
    if (en) {
      out = out.replace(en, (match: string, la: string | undefined, name: string) => {
        const cardKey = enCard.get(keyOf(name));
        if (cardKey === undefined || own.has(cardKey)) return match;
        return la ? `${la} ${AFTER_LA_PLACEHOLDER}` : FOREIGN_CARD_PLACEHOLDER;
      });
    }
    if (vi) {
      out = out.replace(vi, (match: string, la: string, name: string) =>
        ownVi.has(keyOf(name)) ? match : `${la} ${AFTER_LA_PLACEHOLDER}`,
      );
    }
    return out;
  };
}

/** Một lần che (tiện cho test/caller lẻ); dùng `createHistoryRedactor` khi che nhiều chuỗi. */
export function redactForeignCardNames(text: string, deck: CardNames[], drawn: CardNames[]): string {
  return createHistoryRedactor(deck, drawn)(text);
}

/** Lá đã rút cho bộ phát hiện: `nameVi` (snapshot) tuỳ chọn — thiếu thì lấy tên tiếng Việt từ catalog theo `nameEn`. */
export type DetectorCard = Pick<CardNames, "nameEn"> & Partial<Pick<CardNames, "nameVi">>;

/** Dạng chuẩn giữ hoa thường: NFC, gộp khoảng trắng. */
const spacedName = (s: string) => words(s).join(" ");

/**
 * Dựng hàm báo có tên lá ngoài `drawn` trong một chuỗi hay không (cho output-validator, R2).
 * Tiếng Anh — tên nhiều chữ: không phân biệt hoa/thường. Tên một chữ (Strength, Justice, Death, Temperance,
 * Judgement): phân biệt hoa/thường, để từ thường viết thường ("death", "justice") không bị coi là tên lá.
 * Tiếng Việt — tên của 78 lá trong catalog (đều từ hai chữ): phân biệt hoa/thường theo đúng dạng Title Case của tên
 * ("Tòa Tháp", "Sức Mạnh"), để cụm từ thường ("sức mạnh nội tâm", "Sức mạnh…" đầu câu) không bị bắt.
 * Tên của lá đã rút được so khớp cùng lúc (tên dài thử trước) và bỏ qua. Với tiếng Việt, một chỗ khớp thuộc lá đã
 * rút khi một tên của lá đã rút (không phân biệt hoa/thường) bắt đầu ở cùng vị trí và phủ hết chỗ khớp: rút Hoàng
 * Hậu Gậy thì "Hoàng Hậu Gậy" (hay "Hoàng Hậu gậy") không bị đọc thành Hoàng Hậu (The Empress) lạ; rút Hoàng Hậu thì
 * "Hoàng Hậu Gậy" vẫn là lá lạ.
 */
export function createForeignCardDetector(deck: CardNames[], drawn: DetectorCard[]): (text: string) => boolean {
  const own = ownKeys(drawn);
  // So khớp cả tên của lá đã rút (rồi bỏ qua) để một tên lạ nằm trong tên lá đã rút không bị tính.
  const names = [...deck, ...drawn].map((c) => spacedName(c.nameEn)).filter(Boolean);
  const multi = names.filter((n) => n.includes(" "));
  const single = names.filter((n) => !n.includes(" "));
  const english = [
    multi.length > 0 ? new RegExp(`${NOT_WORD_BEFORE}(?:${alternation(multi)})${NOT_WORD_AFTER}`, "giu") : null,
    single.length > 0 ? new RegExp(`${NOT_WORD_BEFORE}(?:${alternation(single)})${NOT_WORD_AFTER}`, "gu") : null,
  ].filter((p): p is RegExp => p !== null);

  const ownVi = new Set<string>();
  for (const c of drawn) if (c.nameVi) ownVi.add(spacedName(c.nameVi));
  for (const c of deck) if (own.has(keyOf(c.nameEn))) ownVi.add(spacedName(c.nameVi));
  ownVi.delete("");
  const viNames = [...deck.map((c) => spacedName(c.nameVi)), ...ownVi].filter(Boolean);
  const vietnamese =
    viNames.length > 0 ? new RegExp(`${NOT_WORD_BEFORE}(?:${alternation(viNames)})${NOT_WORD_AFTER}`, "gu") : null;
  // Sticky, không phân biệt hoa/thường: tên lá đã rút bắt đầu đúng tại vị trí cho trước.
  const ownViAt = ownVi.size > 0 ? new RegExp(`(?:${alternation(ownVi)})${NOT_WORD_AFTER}`, "iuy") : null;

  const coveredByOwn = (text: string, match: RegExpMatchArray): boolean => {
    if (!ownViAt) return false;
    ownViAt.lastIndex = match.index ?? 0;
    const hit = ownViAt.exec(text);
    return hit !== null && hit[0].length >= match[0].length;
  };

  return (text: string): boolean => {
    const normalized = nfc(text);
    if (english.some((p) => [...normalized.matchAll(p)].some((m) => !own.has(keyOf(m[0]))))) return true;
    return vietnamese !== null && [...normalized.matchAll(vietnamese)].some((m) => !coveredByOwn(normalized, m));
  };
}
