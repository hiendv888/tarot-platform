// Implements: FR-UI-016 — máy trạng thái thuần của "Nghe luận giải": idle → speaking → paused → speaking → idle (hết
// hàng đợi hoặc Dừng). Dừng xoá vị trí đang đọc; tạm dừng giữ vị trí. Không chạm speechSynthesis.
import { readAloudText } from "@/lib/i18n/read-aloud";

export type ReadAloudStatus = "idle" | "speaking" | "paused";
/** Phiên đọc trước kết thúc thế nào — chỉ để báo trạng thái; `null` khi chưa đọc lần nào hoặc đang đọc. */
export type ReadAloudOutcome = "done" | "stopped" | "failed" | "noVoice" | null;

export type ReadAloudState = {
  status: ReadAloudStatus;
  /** Đoạn đang đọc (0-based) trong hàng đợi `buildSpeechQueue`. */
  index: number;
  total: number;
  outcome: ReadAloudOutcome;
};

export type ReadAloudAction =
  | { type: "start"; total: number }
  | { type: "pause" }
  | { type: "resume" }
  /** Đoạn `index` đã đọc xong. Mang index để bỏ qua sự kiện trễ của một đoạn cũ. */
  | { type: "chunkEnd"; index: number }
  | { type: "stop" }
  | { type: "fail" }
  /** Lúc phát không có giọng vi cục bộ — không đoạn nào được đọc. */
  | { type: "noVoice" };

export const initialReadAloudState: ReadAloudState = { status: "idle", index: 0, total: 0, outcome: null };

function ended(outcome: Exclude<ReadAloudOutcome, null>): ReadAloudState {
  return { status: "idle", index: 0, total: 0, outcome };
}

/** Hành động không áp dụng cho trạng thái hiện tại trả lại đúng object cũ (React bỏ qua re-render). */
export function readAloudReducer(state: ReadAloudState, action: ReadAloudAction): ReadAloudState {
  switch (action.type) {
    case "start":
      return action.total > 0 ? { status: "speaking", index: 0, total: action.total, outcome: null } : state;
    case "pause":
      return state.status === "speaking" ? { ...state, status: "paused" } : state;
    case "resume":
      return state.status === "paused" ? { ...state, status: "speaking" } : state;
    case "chunkEnd":
      if (state.status !== "speaking" || action.index !== state.index) return state;
      return state.index + 1 < state.total ? { ...state, index: state.index + 1 } : ended("done");
    case "stop":
      return state.status === "idle" ? state : ended("stopped");
    case "fail":
      return state.status === "idle" ? state : ended("failed");
    case "noVoice":
      return state.status === "idle" ? state : ended("noVoice");
  }
}

const t = readAloudText.status;

/** Nội dung vùng `aria-live` — phần đếm từ 1. */
export function readAloudStatusText(state: ReadAloudState): string {
  if (state.status === "speaking") return t.speaking(state.index + 1, state.total);
  if (state.status === "paused") return t.paused(state.index + 1, state.total);
  return state.outcome ? t[state.outcome] : "";
}
