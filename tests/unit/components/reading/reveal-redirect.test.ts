// Implements: FR-UI-005, FR-UI-006 — lật xong thì tự chuyển tới /reading/result/{id}: dừng ~1.2 s để thấy lá cuối, hoặc
// ~0.6 s khi "Bỏ qua hiệu ứng"/reduced motion (vẫn kịp thấy mặt lá); chỉ chuyển một lần, huỷ được khi rời bước.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  RESULT_REDIRECT_DELAY_MS,
  RESULT_REDIRECT_INSTANT_DELAY_MS,
  resultRedirectDelayMs,
  scheduleResultRedirect,
} from "@/components/reading/reveal-redirect";

describe("reveal → result redirect delay", () => {
  it("pauses ~1.2 s after the last flip so the last card is visible", () => {
    expect(RESULT_REDIRECT_DELAY_MS).toBe(1_200);
    expect(resultRedirectDelayMs({ instant: false })).toBe(RESULT_REDIRECT_DELAY_MS);
  });

  it("pauses only ~0.6 s when the faces appear at once (skip / reduced motion)", () => {
    expect(RESULT_REDIRECT_INSTANT_DELAY_MS).toBe(600);
    expect(resultRedirectDelayMs({ instant: true })).toBe(RESULT_REDIRECT_INSTANT_DELAY_MS);
  });
});

describe("reveal → result redirect schedule", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not navigate while the cards are still flipping", () => {
    const navigate = vi.fn();
    scheduleResultRedirect({ done: false, instant: false, navigate });
    vi.advanceTimersByTime(10_000);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("navigates exactly once, after the pause, once every card is revealed", () => {
    const navigate = vi.fn();
    scheduleResultRedirect({ done: true, instant: false, navigate });
    vi.advanceTimersByTime(RESULT_REDIRECT_DELAY_MS - 1);
    expect(navigate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(navigate).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10_000);
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it("uses the short pause after 'Bỏ qua hiệu ứng' or with reduced motion", () => {
    const navigate = vi.fn();
    scheduleResultRedirect({ done: true, instant: true, navigate });
    vi.advanceTimersByTime(RESULT_REDIRECT_INSTANT_DELAY_MS);
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it("cancels when the step unmounts before the pause ends (e.g. the user clicked 'Xem luận giải')", () => {
    const navigate = vi.fn();
    const cancel = scheduleResultRedirect({ done: true, instant: false, navigate });
    vi.advanceTimersByTime(500);
    cancel();
    vi.advanceTimersByTime(10_000);
    expect(navigate).not.toHaveBeenCalled();
  });
});
