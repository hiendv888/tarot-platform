// Implements: FR-UI-005, FR-UI-006 — lật xong thì tự chuyển tới trang kết quả, để reading không bị bỏ lại ở PENDING khi
// người dùng không bấm "Xem luận giải" (trang kết quả mới gọi interpret). Dừng ngắn trước khi chuyển để người dùng kịp
// thấy mặt lá: ~1.2 s sau lá cuối; ~0.6 s khi mặt lá hiện ngay ("Bỏ qua hiệu ứng" hoặc reduced motion).
// Logic thuần (chỉ setTimeout), test được bằng fake timers.

export const RESULT_REDIRECT_DELAY_MS = 1_200;
export const RESULT_REDIRECT_INSTANT_DELAY_MS = 600;

export function resultRedirectDelayMs({ instant }: { instant: boolean }): number {
  return instant ? RESULT_REDIRECT_INSTANT_DELAY_MS : RESULT_REDIRECT_DELAY_MS;
}

export type ResultRedirectInput = {
  /** Mọi lá đã lật xong. `false` ⇒ chưa hẹn giờ. */
  done: boolean;
  /** Mặt lá hiện ngay (bỏ qua hiệu ứng / reduced motion). */
  instant: boolean;
  navigate: () => void;
};

/** Hẹn chuyển trang đúng một lần; trả hàm huỷ (gọi khi bước lật bài unmount hoặc input đổi). */
export function scheduleResultRedirect({ done, instant, navigate }: ResultRedirectInput): () => void {
  if (!done) return () => undefined;
  const timer = setTimeout(navigate, resultRedirectDelayMs({ instant }));
  return () => clearTimeout(timer);
}
