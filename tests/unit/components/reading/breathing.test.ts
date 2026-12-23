// Implements: FR-UI-003 — nhịp thở hít 4s – giữ 4s – thở ra 6s; hạt sáng chạy trong 2–3 giây.
import { describe, expect, it } from "vitest";
import { BREATH_CYCLE_MS, breathPhaseAt } from "@/components/reading/breathing";
import { PARTICLE_INTRO_MAX_MS, crystalParticles } from "@/components/tarot/crystal-particles";

describe("breathing rhythm", () => {
  it("cycles inhale 4s, hold 4s, exhale 6s", () => {
    expect(BREATH_CYCLE_MS).toBe(14_000);
    expect(breathPhaseAt(0)).toMatchObject({ phase: "inhale", secondsLeft: 4 });
    expect(breathPhaseAt(3_999)).toMatchObject({ phase: "inhale", secondsLeft: 1 });
    expect(breathPhaseAt(4_000)).toMatchObject({ phase: "hold", secondsLeft: 4 });
    expect(breathPhaseAt(7_999)).toMatchObject({ phase: "hold", secondsLeft: 1 });
    expect(breathPhaseAt(8_000)).toMatchObject({ phase: "exhale", secondsLeft: 6 });
    expect(breathPhaseAt(13_999)).toMatchObject({ phase: "exhale", secondsLeft: 1 });
  });

  it("repeats after a full cycle", () => {
    expect(breathPhaseAt(14_000)).toMatchObject({ phase: "inhale", secondsLeft: 4 });
    expect(breathPhaseAt(14_000 * 3 + 9_000)).toMatchObject({ phase: "exhale", secondsLeft: 5 });
  });

  it("reports progress within the phase between 0 and 1", () => {
    expect(breathPhaseAt(0).progress).toBe(0);
    expect(breathPhaseAt(2_000).progress).toBeCloseTo(0.5);
    expect(breathPhaseAt(11_000).progress).toBeCloseTo(0.5);
  });

  it("treats a negative clock as the start of the cycle", () => {
    expect(breathPhaseAt(-50)).toMatchObject({ phase: "inhale", secondsLeft: 4, progress: 0 });
  });
});

describe("crystal particles", () => {
  it("is deterministic so server and client render the same markup", () => {
    expect(crystalParticles(12)).toEqual(crystalParticles(12));
    expect(crystalParticles(12)).toHaveLength(12);
  });

  it("keeps every particle inside the crystal box", () => {
    for (const p of crystalParticles(16)) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(100);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(100);
      expect(p.size).toBeGreaterThan(0);
    }
  });

  it("finishes the light-particle intro within 2–3 seconds", () => {
    const ends = crystalParticles(16).map((p) => (p.delay + p.duration) * 1000);
    expect(Math.max(...ends)).toBeLessThanOrEqual(PARTICLE_INTRO_MAX_MS);
    expect(PARTICLE_INTRO_MAX_MS).toBeLessThanOrEqual(3_000);
    expect(Math.max(...ends)).toBeGreaterThanOrEqual(2_000);
  });
});
