// Implements: FR-UI-003 — bố trí hạt sáng quanh thạch anh, tất định (không ngẫu nhiên) để server và client
// render giống nhau; toàn bộ hiệu ứng hạt kết thúc trong 2–3 giây.

export type CrystalParticle = {
  /** Vị trí theo % của khung thạch anh. */
  x: number;
  y: number;
  /** Đường kính (px). */
  size: number;
  /** Trễ và thời lượng (giây). */
  delay: number;
  duration: number;
  /** Quãng bay lên (px). */
  rise: number;
};

export const PARTICLE_INTRO_MAX_MS = 2_800;

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export function crystalParticles(count: number): CrystalParticle[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = i * GOLDEN_ANGLE;
    const radius = 22 + ((i * 7) % 5) * 5; // 22..42 (% từ tâm)
    const x = 50 + Math.cos(angle) * radius;
    const y = 55 + Math.sin(angle) * radius * 0.9;
    return {
      x: Math.min(100, Math.max(0, x)),
      y: Math.min(100, Math.max(0, y)),
      size: 2 + (i % 3),
      delay: ((i * 3) % 7) * 0.08, // 0..0.48s
      duration: 1.8 + (i % 4) * 0.12, // 1.8..2.16s
      rise: 14 + (i % 5) * 4,
    };
  });
}
