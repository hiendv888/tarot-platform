// Implements: FR-UI-003, FR-UI-006 — viên thạch anh tím ở màn chuẩn bị năng lượng. Theo INPUT 2026-12-23, màn này
// LUÔN chuyển động (không áp giảm chuyển động); người dùng rời màn ngay bằng "Bỏ qua" / "Tôi đã sẵn sàng".
// Hiệu ứng (chỉ transform/opacity, lặp vô hạn, vị trí tất định — không Math.random):
//   aura    hào quang co giãn theo nhịp thở 4–4–6 giây
//   halo    hai vòng sáng xoay ngược chiều
//   core    lõi sáng đập nhẹ phía sau tinh thể
//   float   tinh thể lơ lửng, lắc nhẹ
//   shine   vệt sáng quét chéo qua mặt tinh thể
//   sparkle tia lấp lánh ở các đỉnh mặt cắt
//   hạt sáng (data-particle) bay lên liên tục
"use client";

import { motion } from "motion/react";
import { BREATH_CYCLE_MS, BREATH_PATTERN } from "@/components/reading/breathing";
import { crystalParticles } from "@/components/tarot/crystal-particles";

const PARTICLES = crystalParticles(16);
const BREATH_S = BREATH_CYCLE_MS / 1_000;
// Mốc nhịp thở: to dần khi hít, giữ, nhỏ dần khi thở ra.
const BREATH_TIMES = [
  0,
  BREATH_PATTERN[0].ms / BREATH_CYCLE_MS,
  (BREATH_PATTERN[0].ms + BREATH_PATTERN[1].ms) / BREATH_CYCLE_MS,
  1,
];

/** Đỉnh mặt cắt (toạ độ % theo viewBox 200×240) nơi tia lấp lánh xuất hiện. */
const SPARKLES = [
  { x: 50, y: 9, size: 14, delay: 0 },
  { x: 33, y: 32.5, size: 10, delay: 0.9 },
  { x: 67, y: 32.5, size: 11, delay: 1.7 },
  { x: 50, y: 38.3, size: 8, delay: 2.6 },
  { x: 31, y: 40, size: 9, delay: 3.4 },
  { x: 66, y: 70, size: 8, delay: 4.1 },
] as const;

const LOOP = { repeat: Infinity, ease: "easeInOut" } as const;

export type CrystalProps = { className?: string };

export function Crystal({ className }: CrystalProps) {
  return (
    <div data-testid="crystal" className={["relative aspect-[5/6]", className ?? ""].filter(Boolean).join(" ")}>
      <motion.div
        data-crystal-effect="aura"
        aria-hidden="true"
        className="absolute inset-[-30%] rounded-full bg-radial from-crystal/45 via-crystal/12 via-45% to-transparent to-70%"
        initial={{ opacity: 0.55, scale: 0.9 }}
        animate={{ opacity: [0.55, 1, 1, 0.55], scale: [0.9, 1.12, 1.12, 0.9] }}
        transition={{ duration: BREATH_S, times: BREATH_TIMES, ...LOOP }}
      />

      <motion.div
        data-crystal-effect="halo"
        aria-hidden="true"
        className="absolute inset-[-14%] rounded-full border border-dashed border-crystal/35"
        initial={{ rotate: 0 }}
        animate={{ rotate: 360 }}
        transition={{ duration: 28, repeat: Infinity, ease: "linear" }}
      />
      <motion.div
        data-crystal-effect="halo"
        aria-hidden="true"
        className="absolute inset-[-4%] rounded-full border border-gold/25 [border-style:dotted]"
        initial={{ rotate: 0 }}
        animate={{ rotate: -360 }}
        transition={{ duration: 40, repeat: Infinity, ease: "linear" }}
      />

      <motion.div
        data-crystal-effect="float"
        className="relative size-full"
        initial={{ y: 0, rotate: 0 }}
        animate={{ y: [0, -7, 0], rotate: [-1.5, 1.5, -1.5] }}
        transition={{ y: { duration: 6, ...LOOP }, rotate: { duration: 9, ...LOOP } }}
      >
        <motion.div
          data-crystal-effect="core"
          aria-hidden="true"
          className="absolute inset-[22%_26%_18%] rounded-full bg-radial from-white/70 via-crystal/40 to-transparent to-70% blur-md"
          initial={{ opacity: 0.4, scale: 0.85 }}
          animate={{ opacity: [0.4, 0.9, 0.4], scale: [0.85, 1.05, 0.85] }}
          transition={{ duration: 3.5, ...LOOP }}
        />
        <CrystalSvg />
        {SPARKLES.map((s, i) => (
          <motion.span
            key={i}
            data-crystal-effect="sparkle"
            aria-hidden="true"
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${s.x}%`, top: `${s.y}%`, width: s.size, height: s.size }}
            initial={{ opacity: 0, scale: 0, rotate: 0 }}
            animate={{ opacity: [0, 1, 0], scale: [0, 1, 0], rotate: [0, 45, 90] }}
            transition={{ duration: 1.6, delay: s.delay, repeat: Infinity, repeatDelay: 3.2, ease: "easeInOut" }}
          >
            <Sparkle />
          </motion.span>
        ))}
      </motion.div>

      {PARTICLES.map((p, i) => (
        <motion.span
          key={i}
          data-particle=""
          aria-hidden="true"
          className="pointer-events-none absolute rounded-full bg-crystal shadow-[0_0_8px_2px_rgba(182,155,232,0.7)]"
          style={{ left: `${p.x}%`, top: `${p.y}%`, width: p.size, height: p.size }}
          initial={{ opacity: 0, y: 0 }}
          animate={{ opacity: [0, 1, 0], y: -p.rise * 1.6 }}
          transition={{ delay: p.delay, duration: p.duration * 1.6, repeat: Infinity, repeatDelay: 0.4 + (i % 5) * 0.35, ease: "easeOut" }}
        />
      ))}
    </div>
  );
}

/** Ngôi sao 4 cánh cho tia lấp lánh. */
function Sparkle() {
  return (
    <svg viewBox="0 0 20 20" className="size-full drop-shadow-[0_0_6px_rgba(255,255,255,0.9)]">
      <path d="M10 0 12 8 20 10 12 12 10 20 8 12 0 10 8 8Z" fill="#FFFFFF" />
    </svg>
  );
}

function CrystalSvg() {
  return (
    <svg aria-hidden="true" viewBox="0 0 200 240" className="relative size-full drop-shadow-[0_0_18px_rgba(182,155,232,0.55)]">
      <defs>
        <linearGradient id="tarot-crystal-left" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#E6DBFB" />
          <stop offset="100%" stopColor="#B69BE8" />
        </linearGradient>
        <linearGradient id="tarot-crystal-right" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#9C7FDB" />
          <stop offset="100%" stopColor="#5B3FA0" />
        </linearGradient>
        <linearGradient id="tarot-crystal-small" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#CDB8F3" />
          <stop offset="100%" stopColor="#7458BF" />
        </linearGradient>
        <linearGradient id="tarot-crystal-shine" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.75" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <clipPath id="tarot-crystal-clip">
          <path d="M100 22 66 78 66 196 100 222 134 196 134 78Z" />
          <path d="M44 120 62 96 78 122 76 206 50 206Z" />
        </clipPath>
      </defs>
      {/* Tinh thể nhỏ bên trái */}
      <path d="M44 120 62 96 78 122 76 206 50 206Z" fill="url(#tarot-crystal-small)" opacity="0.85" />
      <path d="M62 96 66 124 76 206 78 122Z" fill="#4A2F8A" opacity="0.35" />
      {/* Tinh thể chính */}
      <path d="M100 22 66 78 66 196 100 222Z" fill="url(#tarot-crystal-left)" />
      <path d="M100 22 134 78 134 196 100 222Z" fill="url(#tarot-crystal-right)" />
      <path d="M100 22 66 78 100 92Z" fill="#F4EFFB" opacity="0.55" />
      <path d="M100 22 134 78 100 92Z" fill="#C8B4F1" opacity="0.45" />
      <path d="M100 92 100 222" stroke="#F4EFFB" strokeOpacity="0.35" strokeWidth="1.2" />
      <path d="M66 78 100 92 134 78" stroke="#F4EFFB" strokeOpacity="0.4" strokeWidth="1.2" fill="none" />
      <path d="M78 104 84 170" stroke="#FFFFFF" strokeOpacity="0.5" strokeWidth="2" strokeLinecap="round" />
      {/* Vệt sáng quét chéo, cắt theo hình tinh thể */}
      <g clipPath="url(#tarot-crystal-clip)">
        <motion.g
          data-crystal-effect="shine"
          initial={{ x: -120 }}
          animate={{ x: 220 }}
          transition={{ duration: 2.4, repeat: Infinity, repeatDelay: 3, ease: "easeInOut" }}
        >
          <rect x="0" y="-20" width="46" height="290" fill="url(#tarot-crystal-shine)" transform="rotate(18 23 125)" />
        </motion.g>
      </g>
      {/* Đế */}
      <ellipse cx="96" cy="216" rx="64" ry="8" fill="#B69BE8" opacity="0.18" />
    </svg>
  );
}
