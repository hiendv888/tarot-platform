// Implements: FR-UI-004, FR-UI-012, FR-READ-020 — câu hỏi nháp: validate (trim, 3..500, 5 chủ đề, bối cảnh tuỳ chọn
// trim ≤ 500) và lưu ở sessionStorage['tarot.draft']. Câu hỏi và bối cảnh chỉ nằm trong sessionStorage của tab, không
// bao giờ vào URL (R5). Validation ở đây chỉ là UX — server validate lại (FR-DRAW-005, FR-READ-020).

export const DRAFT_STORAGE_KEY = "tarot.draft";
export const QUESTION_MIN_LENGTH = 3;
export const QUESTION_MAX_LENGTH = 500;
export const CONTEXT_MAX_LENGTH = 500;
export const TOPICS = ["love", "career", "finance", "family", "general"] as const;
export const DEFAULT_TOPIC: Topic = "general";

export type Topic = (typeof TOPICS)[number];
/** `context` là bối cảnh tuỳ chọn đã trim; chuỗi rỗng = người dùng không nhập. */
export type ReadingDraft = { question: string; topic: Topic; context: string };
export type QuestionError = "empty" | "too_short" | "too_long";
export type DraftErrors = { question?: QuestionError; topic?: "invalid"; context?: "too_long" };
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

/** Nháp lưu trước khi có ô bối cảnh không có `context` ⇒ coi như bối cảnh rỗng. */
export function validateDraft(input: { question: string; topic: string; context?: string }): DraftValidation {
  const question = questionError(input.question);
  const { topic } = input;
  const context = (input.context ?? "").trim();
  const contextTooLong = context.length > CONTEXT_MAX_LENGTH;
  if (question === undefined && isTopic(topic) && !contextTooLong) {
    return { ok: true, draft: { question: input.question.trim(), topic, context } };
  }
  const errors: DraftErrors = {};
  if (question) errors.question = question;
  if (!isTopic(topic)) errors.topic = "invalid";
  if (contextTooLong) errors.context = "too_long";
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
    storage.setItem(
      DRAFT_STORAGE_KEY,
      JSON.stringify({ question: draft.question, topic: draft.topic, context: draft.context }),
    );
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
  const { question, topic, context } = parsed as Record<string, unknown>;
  if (typeof question !== "string" || typeof topic !== "string") return null;
  if (context !== undefined && typeof context !== "string") return null;
  const result = validateDraft({ question, topic, context });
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
