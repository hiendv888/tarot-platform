// Implements: FR-UI-005, FR-UI-006 — bố trí bộ úp (tất định, đối xứng), thời lượng xuất hiện 1–2 giây,
// lịch lật lần lượt 0.5–1 giây/lá theo thứ tự vị trí.
import { describe, expect, it } from "vitest";
import {
  CARD_FLIP_DURATION_MS,
  FACE_DOWN_DECK_SIZE,
  deckIntroTiming,
  fanLayout,
  revealSchedule,
} from "@/components/tarot/deck-layout";

describe("face-down deck size", () => {
  it("shows between 12 and 22 cards", () => {
    expect(FACE_DOWN_DECK_SIZE).toBeGreaterThanOrEqual(12);
    expect(FACE_DOWN_DECK_SIZE).toBeLessThanOrEqual(22);
  });
});

describe("fan layout", () => {
  const fan = fanLayout(FACE_DOWN_DECK_SIZE);

  it("is deterministic, so server and client render the same markup", () => {
    expect(fanLayout(FACE_DOWN_DECK_SIZE)).toEqual(fan);
  });

  it("has one slot per card, left to right, inside the container", () => {
    expect(fan).toHaveLength(FACE_DOWN_DECK_SIZE);
    for (let i = 1; i < fan.length; i += 1) expect(fan[i].leftPct).toBeGreaterThan(fan[i - 1].leftPct);
    for (const slot of fan) {
      expect(slot.leftPct).toBeGreaterThanOrEqual(0);
      expect(slot.leftPct).toBeLessThanOrEqual(100);
    }
  });

  it("is symmetric around the centre: rotation flips sign, the drop is mirrored", () => {
    const n = fan.length;
    for (let i = 0; i < n; i += 1) {
      const mirror = fan[n - 1 - i];
      expect(fan[i].rotateDeg).toBeCloseTo(-mirror.rotateDeg, 5);
      expect(fan[i].dropPx).toBeCloseTo(mirror.dropPx, 5);
      expect(fan[i].leftPct + mirror.leftPct).toBeCloseTo(100, 5);
    }
    expect(fan[0].rotateDeg).toBeLessThan(0);
    expect(fan[n - 1].rotateDeg).toBeGreaterThan(0);
  });

  it("drops the outer cards lower than the middle ones (an arc)", () => {
    const mid = Math.floor(fan.length / 2);
    expect(fan[0].dropPx).toBeGreaterThan(fan[mid].dropPx);
  });

  it("handles a single card", () => {
    expect(fanLayout(1)).toEqual([{ leftPct: 50, dropPx: 0, rotateDeg: 0 }]);
  });
});

describe("deck intro timing", () => {
  it("finishes the whole appearance within 1–2 seconds", () => {
    const timing = deckIntroTiming(FACE_DOWN_DECK_SIZE - 1, FACE_DOWN_DECK_SIZE);
    const totalSec = timing.delay + timing.duration;
    expect(totalSec).toBeGreaterThanOrEqual(1);
    expect(totalSec).toBeLessThanOrEqual(2);
  });

  it("staggers cards left to right", () => {
    expect(deckIntroTiming(0, 22).delay).toBe(0);
    expect(deckIntroTiming(5, 22).delay).toBeGreaterThan(deckIntroTiming(4, 22).delay);
  });
});

describe("reveal schedule", () => {
  it("flips each card in 0.5–1 second", () => {
    expect(CARD_FLIP_DURATION_MS).toBeGreaterThanOrEqual(500);
    expect(CARD_FLIP_DURATION_MS).toBeLessThanOrEqual(1000);
  });

  it("flips the cards one after another in position order, then finishes", () => {
    const { startsAtMs, doneAtMs } = revealSchedule(3);
    expect(startsAtMs).toHaveLength(3);
    for (let k = 1; k < startsAtMs.length; k += 1) {
      // Lá sau chỉ bắt đầu khi lá trước đã lật xong.
      expect(startsAtMs[k]).toBeGreaterThanOrEqual(startsAtMs[k - 1] + CARD_FLIP_DURATION_MS);
    }
    expect(doneAtMs).toBe(startsAtMs[2] + CARD_FLIP_DURATION_MS);
  });

  it("has nothing to schedule for zero cards", () => {
    expect(revealSchedule(0)).toEqual({ startsAtMs: [], doneAtMs: 0 });
  });
});
