// Implements: FR-UI-010, FR-UI-011, FR-READ-015, FR-READ-016 — trạng thái thuần của ô hỏi tiếp (không React, test được):
// - ẩn 2 message đầu (câu hỏi gốc + tóm tắt luận giải), đếm lượt đã trả lời (tối đa 5);
// - đang gửi thì lần gửi thứ hai không sinh request (không double submit);
// - idempotency key sinh MỘT lần cho mỗi câu hỏi, giữ nguyên khi "Gửi lại" và khi server trả 202 (R6);
// - 409 hết lượt ⇒ ẩn ô nhập; 422 ⇒ kênh hỗ trợ, dừng chat, và trang kết quả thay cả view bằng màn hình hỗ trợ (R4).
import {
  clientFailure,
  crisisResourcesFrom,
  type ApiFailure,
  type ApiResult,
  type ChatMessage,
  type FollowUpBody,
  type FollowUpOutcome,
  type SupportLink,
} from "@/components/reading/api-client";
import { resultText } from "@/lib/i18n/result";

export const FOLLOW_UP_LIMIT = 5;
export const FOLLOW_UP_MAX_LENGTH = 500;
/** 202 `processing`: gửi lại cùng khoá sau 2 s, tối đa 30 lần (~60 s). */
export const PROCESSING_RETRY_MS = 2_000;
export const PROCESSING_MAX_ATTEMPTS = 30;
/** Số message đầu của hội thoại thuộc luận giải gốc — không hiển thị trong chat. */
const INITIAL_MESSAGES = 2;

export type PendingSend = {
  question: string;
  key: string;
  status: "sending" | "failed";
  failure: ApiFailure | null;
};

export type ChatState = {
  /** Chỉ message hỏi tiếp (đã bỏ 2 message đầu). */
  messages: ChatMessage[];
  loaded: boolean;
  loadFailed: boolean;
  pending: PendingSend | null;
  limitReached: boolean;
  crisis: SupportLink[] | null;
  notCompleted: boolean;
};

export type ChatAction =
  | { type: "loaded"; messages: ChatMessage[] }
  | { type: "load_failed" }
  | { type: "answered"; key: string; message: ChatMessage }
  | { type: "failed"; key: string; failure: ApiFailure }
  | { type: "dismiss" };

export type SendStep = { state: ChatState; request: FollowUpBody | null };

function fromAllMessages(all: readonly ChatMessage[]): Pick<ChatState, "messages" | "limitReached"> {
  const messages = all.slice(INITIAL_MESSAGES);
  return { messages, limitReached: countAnswers(messages) >= FOLLOW_UP_LIMIT };
}

function countAnswers(messages: readonly ChatMessage[]): number {
  return messages.filter((m) => m.role === "assistant").length;
}

/** `allMessages` = toàn bộ hội thoại do server render; `null` ⇒ client tự tải. */
export function initialChatState(allMessages: readonly ChatMessage[] | null): ChatState {
  const base: ChatState = {
    messages: [],
    loaded: false,
    loadFailed: false,
    pending: null,
    limitReached: false,
    crisis: null,
    notCompleted: false,
  };
  return allMessages ? { ...base, ...fromAllMessages(allMessages), loaded: true } : base;
}

export function answeredCount(state: ChatState): number {
  return countAnswers(state.messages);
}

export function remainingFollowUps(state: ChatState): number {
  return Math.max(0, FOLLOW_UP_LIMIT - answeredCount(state));
}

/** Ô nhập còn hiện không (đã tải xong, chưa hết lượt, không ở màn hình hỗ trợ). */
export function canCompose(state: ChatState): boolean {
  return state.loaded && !state.limitReached && state.crisis === null && !state.notCompleted;
}

function isSending(state: ChatState): boolean {
  return state.pending?.status === "sending";
}

/** Bắt đầu gửi câu hỏi mới với khoá mới. Đang gửi / câu hỏi rỗng / quá 500 ký tự ⇒ không có request. */
export function startSend(state: ChatState, rawQuestion: string, key: string): SendStep {
  const question = rawQuestion.trim();
  if (!canCompose(state) || isSending(state)) return { state, request: null };
  if (question.length === 0 || question.length > FOLLOW_UP_MAX_LENGTH) return { state, request: null };
  return {
    state: { ...state, pending: { question, key, status: "sending", failure: null } },
    request: { question, idempotency_key: key },
  };
}

/** "Gửi lại" câu hỏi lỗi với ĐÚNG khoá cũ — server không gọi LLM lần hai nếu lần trước đã thành công. */
export function startRetry(state: ChatState): SendStep {
  const pending = state.pending;
  if (!pending || pending.status !== "failed" || !canCompose(state)) return { state, request: null };
  return {
    state: { ...state, pending: { ...pending, status: "sending", failure: null } },
    request: { question: pending.question, idempotency_key: pending.key },
  };
}

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case "loaded":
      return { ...state, ...fromAllMessages(action.messages), loaded: true, loadFailed: false };
    case "load_failed":
      return { ...state, loadFailed: true };
    case "dismiss":
      return state.pending?.status === "failed" ? { ...state, pending: null } : state;
    case "answered": {
      if (state.pending?.key !== action.key) return state;
      const question: ChatMessage = {
        id: `local-${action.key}`,
        role: "user",
        content: state.pending.question,
        created_at: action.message.created_at,
      };
      const messages = [...state.messages, question, action.message];
      return { ...state, messages, pending: null, limitReached: countAnswers(messages) >= FOLLOW_UP_LIMIT };
    }
    case "failed": {
      if (state.pending?.key !== action.key) return state;
      switch (action.failure.code) {
        case "FOLLOW_UP_LIMIT_REACHED":
          return { ...state, pending: null, limitReached: true };
        case "CRISIS_DETECTED":
          return { ...state, pending: null, crisis: crisisResourcesFrom(action.failure.details) };
        case "READING_NOT_COMPLETED":
          return { ...state, pending: null, notCompleted: true };
        default:
          return { ...state, pending: { ...state.pending, status: "failed", failure: action.failure } };
      }
    }
  }
}

/**
 * Kênh hỗ trợ khi câu hỏi tiếp bị chặn vì khủng hoảng (422 `CRISIS_DETECTED`), `null` cho mọi kết quả khác. Trang kết
 * quả dùng nó để thay CẢ view (lá, luận giải, chat) bằng màn hình hỗ trợ — FR-UI-011: không hiển thị lá bài (R4).
 */
export function crisisFromAction(action: ChatAction): SupportLink[] | null {
  if (action.type !== "failed" || action.failure.code !== "CRISIS_DETECTED") return null;
  return crisisResourcesFrom(action.failure.details);
}

/** Lỗi mà gửi lại cùng câu hỏi không thể thành công ngay. */
const NO_RETRY: ReadonlySet<string> = new Set(["AI_QUOTA_EXCEEDED", "AI_DAILY_CAP_REACHED", "AI_NOT_CONFIGURED", "VALIDATION_ERROR", "NOT_FOUND"]);

/** Câu cố định theo mã lỗi — không dùng message thô của server. */
export function followUpFailureCopy(failure: ApiFailure): { text: string; canRetry: boolean } {
  const e = resultText.followUp.errors;
  const canRetry = !NO_RETRY.has(failure.code);
  switch (failure.code) {
    case "RATE_LIMITED":
      return { text: e.rateLimited, canRetry };
    case "AI_QUOTA_EXCEEDED":
      return { text: e.quotaExceeded, canRetry };
    case "AI_DAILY_CAP_REACHED":
      return { text: e.dailyCap, canRetry };
    case "AI_NOT_CONFIGURED":
      return { text: e.unavailable, canRetry };
    case "VALIDATION_ERROR":
      return { text: e.validation, canRetry };
    case "NOT_FOUND":
      return { text: e.notFound, canRetry };
    default:
      return { text: e.generic, canRetry };
  }
}

/** UUID v4 cho idempotency key; dùng `crypto.randomUUID` khi có, nếu không thì dựng từ `getRandomValues`. */
export function newIdempotencyKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export type FollowUpDeps = {
  ask: (body: FollowUpBody) => Promise<ApiResult<FollowUpOutcome>>;
  sleep: (ms: number) => Promise<void>;
  /** `false` khi trang đã rời đi: dừng gửi lại. */
  isActive: () => boolean;
};

/**
 * Gửi một câu hỏi tới khi có kết quả cuối: 202 ⇒ chờ 2 s rồi gửi lại CÙNG khoá, tối đa 30 lần ⇒ `PROCESSING_TIMEOUT`
 * (vẫn "Gửi lại" được với cùng khoá). Trả action cho reducer, hoặc `null` nếu trang không còn hoạt động.
 */
export async function deliverFollowUp(request: FollowUpBody, deps: FollowUpDeps): Promise<ChatAction | null> {
  const key = request.idempotency_key;
  for (let attempt = 1; ; attempt += 1) {
    const result = await deps.ask(request);
    if (!deps.isActive()) return null;
    if (!result.ok) return { type: "failed", key, failure: result };
    if (result.data.kind === "answered") return { type: "answered", key, message: result.data.message };
    if (attempt >= PROCESSING_MAX_ATTEMPTS) return { type: "failed", key, failure: clientFailure("PROCESSING_TIMEOUT", 202) };
    await deps.sleep(PROCESSING_RETRY_MS);
    if (!deps.isActive()) return null;
  }
}
