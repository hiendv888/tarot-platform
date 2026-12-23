// Implements: FR-UI-003 — nhịp thở của bước chuẩn bị: hít vào 4s – giữ 4s – thở ra 6s, lặp lại.

export type BreathPhase = "inhale" | "hold" | "exhale";

export const BREATH_PATTERN: ReadonlyArray<{ phase: BreathPhase; ms: number }> = [
  { phase: "inhale", ms: 4_000 },
  { phase: "hold", ms: 4_000 },
  { phase: "exhale", ms: 6_000 },
];

export const BREATH_CYCLE_MS = BREATH_PATTERN.reduce((sum, step) => sum + step.ms, 0);

export type BreathState = {
  phase: BreathPhase;
  /** Số giây còn lại của pha, làm tròn lên (4, 3, 2, 1). */
  secondsLeft: number;
  /** Tiến độ trong pha, 0 ≤ progress < 1. */
  progress: number;
};

export function breathPhaseAt(elapsedMs: number): BreathState {
  let t = Math.max(0, elapsedMs) % BREATH_CYCLE_MS;
  let i = 0;
  while (i < BREATH_PATTERN.length - 1 && t >= BREATH_PATTERN[i].ms) {
    t -= BREATH_PATTERN[i].ms;
    i += 1;
  }
  const step = BREATH_PATTERN[i];
  return { phase: step.phase, secondsLeft: Math.ceil((step.ms - t) / 1_000), progress: t / step.ms };
}
