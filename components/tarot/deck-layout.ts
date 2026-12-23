// Implements: FR-UI-005, FR-UI-006 — bố trí bộ lá úp và thời gian của hiệu ứng: tất định (không ngẫu nhiên)
// để server và client render giống nhau; xuất hiện trong 1–2 giây; lật 0.6 giây/lá, lần lượt theo vị trí.

/** Số lá úp hiển thị để người dùng chọn (12–22). Chỉ là trình diễn, không liên quan tới 78 lá được rút. */
export const FACE_DOWN_DECK_SIZE = 22;
export const CARD_FLIP_DURATION_MS = 600;
/** Khoảng nghỉ giữa hai lần lật (sau khi lá trước lật xong). */
export const CARD_FLIP_GAP_MS = 150;
/** Trễ trước lá đầu tiên, để các ô vị trí kịp hiện ra. */
export const REVEAL_INITIAL_DELAY_MS = 300;

const INTRO_CARD_DURATION_SEC = 0.6;
const INTRO_SPREAD_SEC = 0.9;
const INTRO_MAX_STEP_SEC = 0.06;

export type FanSlot = {
  /** Tâm lá theo % chiều ngang khung. */
  leftPct: number;
  /** Độ hạ xuống (px) — lá ở hai đầu thấp hơn, tạo vòng cung. */
  dropPx: number;
  /** Góc nghiêng (độ), âm bên trái, dương bên phải. */
  rotateDeg: number;
};

export type FanOptions = { spanPct?: number; maxRotateDeg?: number; maxDropPx?: number };

/** Xếp `count` lá thành hình quạt đối xứng quanh tâm. */
export function fanLayout(count: number, options: FanOptions = {}): FanSlot[] {
  const { spanPct = 76, maxRotateDeg = 18, maxDropPx = 28 } = options;
  if (count <= 1) return count === 1 ? [{ leftPct: 50, dropPx: 0, rotateDeg: 0 }] : [];
  const mid = (count - 1) / 2;
  return Array.from({ length: count }, (_, i) => {
    const t = (i - mid) / mid; // −1 … 1
    return {
      leftPct: round(50 + (t * spanPct) / 2),
      dropPx: round(t * t * maxDropPx),
      rotateDeg: round(t * maxRotateDeg),
    };
  });
}

/** Trễ/thời lượng (giây) cho lá thứ `index` khi bộ bài xuất hiện; toàn bộ kết thúc trong ~1.5 giây. */
export function deckIntroTiming(index: number, count: number): { delay: number; duration: number } {
  const step = count > 1 ? Math.min(INTRO_MAX_STEP_SEC, INTRO_SPREAD_SEC / (count - 1)) : 0;
  return { delay: round(index * step), duration: INTRO_CARD_DURATION_SEC };
}

/** Mốc (ms) bắt đầu lật từng lá theo thứ tự vị trí, và mốc khi lá cuối lật xong. */
export function revealSchedule(count: number): { startsAtMs: number[]; doneAtMs: number } {
  if (count <= 0) return { startsAtMs: [], doneAtMs: 0 };
  const startsAtMs = Array.from(
    { length: count },
    (_, k) => REVEAL_INITIAL_DELAY_MS + k * (CARD_FLIP_DURATION_MS + CARD_FLIP_GAP_MS),
  );
  return { startsAtMs, doneAtMs: startsAtMs[count - 1] + CARD_FLIP_DURATION_MS };
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
