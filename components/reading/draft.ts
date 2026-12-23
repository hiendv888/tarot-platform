// Implements: FR-UI-004 — câu hỏi nháp: validate (trim, 3..500, 5 chủ đề) và lưu ở sessionStorage['tarot.draft'].
// Câu hỏi chỉ nằm trong sessionStorage của tab, không bao giờ vào URL (R5). Validation ở đây chỉ là UX —
// server validate lại (FR-DRAW-005).

export const DRAFT_STORAGE_KEY = "tarot.draft";
export const QUESTION_MIN_LENGTH = 3;
export const QUESTION_MAX_LENGTH = 500;
export const TOPICS = ["love", "career", "finance", "family", "general"] as const;
export const DEFAULT_TOPIC: Topic = "general";

export type Topic = (typeof TOPICS)[number];
export type ReadingDraft = { question: string; topic: Topic };
export type QuestionError = "empty" | "too_short" | "too_long";
export type DraftErrors = { question?: QuestionError; topic?: "invalid" };
export type DraftValidation = { ok: true; draft: ReadingDraft } | { ok: false; errors: DraftErrors };
export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function isTopic(value: unknown): value is Topic {
  return typeof value === "string" && (TOPICS as readonly string[]).includes(value);
}

/** Độ dài tính sau trim, cùng cách với server (đơn vị UTF-16 của `String.length`). */
export function questionLength(question: string): number {
  return question.trim().length;
}

export function questionError(question: string): QuestionError | undefined {
  const length = questionLength(question);
  if (length === 0) return "empty";
  if (length < QUESTION_MIN_LENGTH) return "too_short";
  if (length > QUESTION_MAX_LENGTH) return "too_long";
  return undefined;
}

export function validateDraft(input: { question: string; topic: string }): DraftValidation {
  const question = questionError(input.question);
  const { topic } = input;
  if (question === undefined && isTopic(topic)) {
    return { ok: true, draft: { question: input.question.trim(), topic } };
  }
  const errors: DraftErrors = {};
  if (question) errors.question = question;
  if (!isTopic(topic)) errors.topic = "invalid";
  return { ok: false, errors };
}

/** `window.sessionStorage` có thể ném lỗi khi trình duyệt chặn lưu trữ — trả `null` thay vì ném. */
export function browserSessionStorage(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** Lưu nháp. `false` khi không lưu được (storage bị chặn/đầy) — caller hiển thị lỗi, không đi tiếp. */
export function saveDraft(storage: StorageLike | null, draft: ReadingDraft): boolean {
  if (!storage) return false;
  try {
    storage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({ question: draft.question, topic: draft.topic }));
    return true;
  } catch {
    return false;
  }
}

/** Đọc nháp đã lưu; dữ liệu hỏng hoặc không hợp lệ được coi như không có nháp. */
export function readDraft(storage: StorageLike | null): ReadingDraft | null {
  if (!storage) return null;
  let parsed: unknown;
  try {
    const raw = storage.getItem(DRAFT_STORAGE_KEY);
    if (raw === null) return null;
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const { question, topic } = parsed as Record<string, unknown>;
  if (typeof question !== "string" || typeof topic !== "string") return null;
  const result = validateDraft({ question, topic });
  return result.ok ? result.draft : null;
}

/** Xoá nháp (vd. sau khi reading đã tạo xong). `false` khi storage bị chặn. */
export function clearDraft(storage: StorageLike | null): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(DRAFT_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
