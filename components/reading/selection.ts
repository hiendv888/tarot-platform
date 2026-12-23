// Implements: FR-UI-005, FR-UI-015 — chọn lá trên bộ úp (tới 10 lá, kể cả "Rút ngẫu nhiên tất cả") và map lá server
// theo thứ tự chọn.
// R1: "lá thứ k người dùng bấm" chỉ là trình diễn. Lá thật, thứ tự và chiều là của server (display_order k);
// không có gì ở đây ảnh hưởng tới lá được rút, và không có gì từ đây được gửi lên server.
import type { ReadingCard } from "@/components/reading/api-client";

export type SelectionState = {
  /** Số lá phải chọn (= cardCount của spread). */
  readonly required: number;
  /** Số lá úp đang hiển thị. */
  readonly deckSize: number;
  /** Chỉ số lá úp theo thứ tự người dùng bấm. */
  readonly picks: readonly number[];
  /** `true` khi đã đủ `required` lá — mọi lần bấm sau bị bỏ qua. */
  readonly locked: boolean;
};

export type SelectionAction = { type: "pick"; index: number };

/** Lá server ở vị trí k gắn với lá úp thứ `deckIndex` mà người dùng bấm lần thứ k. */
export type DrawnSlot = { deckIndex: number; card: ReadingCard };

export function initSelection(required: number, deckSize: number): SelectionState {
  if (!Number.isInteger(required) || required < 1 || !Number.isInteger(deckSize) || deckSize < required) {
    throw new RangeError(`invalid selection: required=${required}, deckSize=${deckSize}`);
  }
  return { required, deckSize, picks: [], locked: false };
}

/**
 * Bấm một lá úp. Trả lại đúng object cũ khi lần bấm không có tác dụng (đã chọn, ngoài bộ, đã khoá)
 * để React bỏ qua re-render và caller nhận biết được bằng so sánh `===`.
 */
export function selectionReducer(state: SelectionState, action: SelectionAction): SelectionState {
  const { index } = action;
  if (state.locked) return state;
  if (!Number.isInteger(index) || index < 0 || index >= state.deckSize) return state;
  if (state.picks.includes(index)) return state;
  const picks = [...state.picks, index];
  return { ...state, picks, locked: picks.length >= state.required };
}

/** Áp lần bấm; `shouldSend` chỉ `true` ở đúng lần bấm làm bộ chọn chuyển sang khoá (một request duy nhất). */
export function applyPick(state: SelectionState, index: number): { state: SelectionState; shouldSend: boolean } {
  const next = selectionReducer(state, { type: "pick", index });
  return { state: next, shouldSend: next !== state && next.locked };
}

/**
 * Lá thứ k người dùng bấm ↔ lá có `display_order = k` do server trả. `null` khi số lá không khớp hoặc
 * `display_order` không đúng 0..N−1 — caller coi là response hỏng, không tự ghép lá.
 */
export function mapPicksToCards(picks: readonly number[], cards: readonly ReadingCard[]): DrawnSlot[] | null {
  if (picks.length !== cards.length) return null;
  const ordered = [...cards].sort((a, b) => a.display_order - b.display_order);
  if (!ordered.every((card, k) => card.display_order === k)) return null;
  return ordered.map((card, k) => ({ deckIndex: picks[k], card }));
}

/** Còn lá úp phải chọn và bộ chọn chưa khoá — điều kiện để nút "Rút ngẫu nhiên tất cả" có tác dụng. */
export function canPickAll(state: Pick<SelectionState, "required" | "picks" | "locked">): boolean {
  return !state.locked && state.picks.length < state.required;
}

/**
 * Implements: FR-UI-015, FR-DRAW-011 — "Rút ngẫu nhiên tất cả": chọn các lá úp còn thiếu theo thứ tự trình diễn tất
 * định. Lá đã bấm giữ nguyên thứ tự; lá thêm vào lấy theo `order` (nếu có) rồi theo thứ tự mặc định — trải đều trên
 * các lá úp chưa chọn, từ trái sang phải. Mọi lá đi qua `selectionReducer`, nên không trùng, không ngoài bộ, không
 * vượt `required`. Đã khoá ⇒ trả đúng object cũ.
 * R1: chỉ là trình diễn. Không dùng nguồn ngẫu nhiên ở client — lá thật do server rút bằng CSPRNG và map theo
 * `display_order` (mapPicksToCards); request vẫn chỉ có {question, topic, spread_type}.
 */
export function pickAllRemaining(state: SelectionState, order: readonly number[] = []): SelectionState {
  if (!canPickAll(state)) return state;
  let next = state;
  for (const index of order) {
    if (next.locked) return next;
    next = selectionReducer(next, { type: "pick", index });
  }
  for (const index of evenlySpreadUnpicked(next)) {
    next = selectionReducer(next, { type: "pick", index });
  }
  return next;
}

/** Như `applyPick`: `shouldSend` chỉ `true` khi lần bấm này làm bộ chọn chuyển sang khoá (một request duy nhất). */
export function applyPickAll(
  state: SelectionState,
  order?: readonly number[],
): { state: SelectionState; shouldSend: boolean } {
  const next = pickAllRemaining(state, order);
  return { state: next, shouldSend: next !== state && next.locked };
}

/**
 * `missing` lá úp chưa chọn, cách đều nhau trên dãy lá úp còn lại (lấy điểm giữa của mỗi đoạn). Bước ≥ 1 vì
 * `missing ≤ số lá còn lại`, nên các chỉ số tăng dần và không trùng.
 */
function evenlySpreadUnpicked(state: SelectionState): number[] {
  if (state.locked) return [];
  const missing = state.required - state.picks.length;
  const chosen = new Set(state.picks);
  const available = Array.from({ length: state.deckSize }, (_, i) => i).filter((i) => !chosen.has(i));
  if (missing <= 0 || missing > available.length) return [];
  return Array.from({ length: missing }, (_, j) => available[Math.floor(((j + 0.5) * available.length) / missing)]);
}

export type RequestGate = {
  /** `true` nếu được phép bắt đầu request (không có request nào đang chạy). */
  tryStart(): boolean;
  finish(): void;
  inFlight(): boolean;
};

/**
 * Khoá đồng bộ chống double submit. Dùng trong ref: state React cập nhật bất đồng bộ nên hai lần bấm
 * trong cùng một frame vẫn thấy state cũ; cờ này đổi ngay lập tức.
 */
export function createRequestGate(): RequestGate {
  let running = false;
  return {
    tryStart() {
      if (running) return false;
      running = true;
      return true;
    },
    finish() {
      running = false;
    },
    inFlight: () => running,
  };
}
