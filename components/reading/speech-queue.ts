// Implements: FR-UI-016 — logic thuần cho "Nghe luận giải": tách luận giải thành các đoạn ≤ 200 ký tự theo câu (giới
// hạn một utterance của trình duyệt), chọn giọng tiếng Việt có sẵn trên máy, phát hiện Web Speech API. Không I/O.

export type SpeechSection = { title?: string; text: string };

/** Phần của `SpeechSynthesisVoice` mà logic chọn giọng dùng — tách ra để test không cần DOM. */
export type VoiceLike = { readonly lang: string; readonly localService?: boolean; readonly name?: string };

/** Utterance dài bị Chrome cắt ngang (~15 s); 200 ký tự tiếng Việt ở tốc độ 1 đọc trong khoảng 10–13 s. */
export const SPEECH_CHUNK_MAX_CHARS = 200;

// Hết câu: . ! ? … (gồm "..."), có thể kèm ngoặc/nháy đóng. Từ phải đứng cuối token nên "3.5" không bị tách.
const SENTENCE_END = /[.!?…]+["'”’»)\]]*$/;
// Chỗ ngắt mềm trong một câu quá dài: dấu phẩy, chấm phẩy, hai chấm, hoặc gạch ngang đứng riêng.
const CLAUSE_END = /(?:[,;:]["'”’»)\]]*|^[-–—]+)$/;
const LINE_BREAK = /[\r\n\u2028\u2029]+/;

/**
 * Hàng đợi đọc to: với mỗi phần có nội dung, đọc tiêu đề rồi nội dung, giữ nguyên thứ tự.
 * - Chuẩn hoá NFC và khoảng trắng; xuống dòng là ranh giới cứng (dòng danh sách không dính vào nhau).
 * - Gộp các câu liền nhau thành đoạn ≤ `maxChars`, chỉ cắt ở cuối câu; câu dài hơn `maxChars` mới cắt ở dấu phẩy/
 *   chấm phẩy/hai chấm, rồi ở khoảng trắng, cuối cùng mới cắt cứng một token quá dài (không bao giờ tách một code point).
 * - Phần có nội dung rỗng bị bỏ qua (không đọc tiêu đề trơ trọi); không bao giờ sinh đoạn rỗng.
 */
export function buildSpeechQueue(sections: readonly SpeechSection[], maxChars: number = SPEECH_CHUNK_MAX_CHARS): string[] {
  if (!Number.isFinite(maxChars) || maxChars < 1) {
    throw new RangeError(`maxChars must be a finite number ≥ 1, got ${maxChars}`);
  }
  const max = Math.floor(maxChars);
  const queue: string[] = [];
  for (const section of sections) {
    const body = chunkText(section.text, max);
    if (body.length === 0) continue;
    queue.push(...chunkText(section.title ?? "", max), ...body);
  }
  return queue;
}

function chunkText(text: string, max: number): string[] {
  const chunks: string[] = [];
  for (const rawLine of text.normalize("NFC").split(LINE_BREAK)) {
    const line = rawLine.replace(/\s+/g, " ").trim();
    if (!line) continue;
    const atoms: string[] = [];
    for (const sentence of groupWords(line.split(" "), SENTENCE_END)) {
      if (sentence.length <= max) {
        atoms.push(sentence);
        continue;
      }
      for (const clause of groupWords(sentence.split(" "), CLAUSE_END)) {
        if (clause.length <= max) {
          atoms.push(clause);
          continue;
        }
        for (const word of clause.split(" ")) {
          atoms.push(...(word.length <= max ? [word] : hardCut(word, max)));
        }
      }
    }
    chunks.push(...pack(atoms, max));
  }
  return chunks;
}

/** Gom từ thành nhóm, đóng nhóm sau từ khớp `end`. */
function groupWords(words: readonly string[], end: RegExp): string[] {
  const groups: string[] = [];
  let current: string[] = [];
  for (const word of words) {
    current.push(word);
    if (end.test(word)) {
      groups.push(current.join(" "));
      current = [];
    }
  }
  if (current.length > 0) groups.push(current.join(" "));
  return groups;
}

/** Ghép các mảnh (mỗi mảnh ≤ max) liền nhau bằng một khoảng trắng chừng nào còn ≤ max. */
function pack(atoms: readonly string[], max: number): string[] {
  const out: string[] = [];
  let current = "";
  for (const atom of atoms) {
    if (!current) {
      current = atom;
    } else if (current.length + 1 + atom.length <= max) {
      current = `${current} ${atom}`;
    } else {
      out.push(current);
      current = atom;
    }
  }
  if (current) out.push(current);
  return out;
}

/** Cắt cứng theo code point (không tách cặp surrogate). */
function hardCut(word: string, max: number): string[] {
  const out: string[] = [];
  let current = "";
  for (const char of word) {
    if (current && current.length + char.length > max) {
      out.push(current);
      current = "";
    }
    current += char;
  }
  if (current) out.push(current);
  return out;
}

/** 2 = đúng vi-VN, 1 = tiếng Việt khác (vi, vi-…), 0 = không phải tiếng Việt. */
function vietnameseRank(lang: string): number {
  const tag = lang.replace(/_/g, "-").toLowerCase();
  if (tag === "vi-vn") return 2;
  return /^vi(?:-|$)/.test(tag) ? 1 : 0;
}

/**
 * Giọng tiếng Việt tốt nhất có sẵn trên máy: ưu tiên đúng `vi-VN`, rồi `vi`/`vi-*`; ngang nhau thì lấy giọng đầu.
 * Bỏ giọng online (`localService === false`): trình duyệt gửi văn bản tới máy chủ của hãng để tổng hợp, trái với
 * FR-UI-016 "không gửi nội dung ra dịch vụ ngoài" (luận giải là dữ liệu nhạy cảm — R5). Không có ⇒ `null`.
 */
export function pickVietnameseVoice<V extends VoiceLike>(voices: readonly V[] | null | undefined): V | null {
  let best: V | null = null;
  let bestRank = 0;
  for (const voice of voices ?? []) {
    if (voice.localService === false) continue;
    const rank = vietnameseRank(voice.lang ?? "");
    if (rank > bestRank) {
      best = voice;
      bestRank = rank;
    }
  }
  return best;
}

export type SpeechSupportEnv = { speechSynthesis?: unknown; SpeechSynthesisUtterance?: unknown };

/** `true` khi môi trường (thường là `window`) có cả `speechSynthesis` lẫn `SpeechSynthesisUtterance`. */
export function isSpeechSynthesisSupported(env: SpeechSupportEnv | null | undefined): boolean {
  return (
    env != null &&
    "speechSynthesis" in env &&
    env.speechSynthesis != null &&
    "SpeechSynthesisUtterance" in env &&
    typeof env.SpeechSynthesisUtterance === "function"
  );
}
