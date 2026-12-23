// Implements: FR-UI-003, FR-UI-006 — viên thạch anh tím SVG + glow + hạt sáng (2–3 giây);
// khi giảm chuyển động: glow tĩnh, không hạt sáng.
"use client";

import { motion } from "motion/react";
import { useReducedMotion } from "@/components/motion/use-reduced-motion";
import { crystalParticles } from "@/components/tarot/crystal-particles";

const PARTICLES = crystalParticles(14);

export type CrystalProps = { className?: string };

export function Crystal({ className }: CrystalProps) {
  const reduced = useReducedMotion();

  return (
    <div data-testid="crystal" className={["relative aspect-[5/6]", className ?? ""].filter(Boolean).join(" ")}>
      {reduced ? (
        <div aria-hidden="true" className="absolute inset-[-18%] rounded-full bg-radial from-crystal/40 via-crystal/10 via-45% to-transparent to-70% opacity-70" />
      ) : (
        <motion.div
          aria-hidden="true"
          className="absolute inset-[-18%] rounded-full bg-radial from-crystal/40 via-crystal/10 via-45% to-transparent to-70%"
          initial={{ opacity: 0.25, scale: 0.85 }}
          animate={{ opacity: [0.25, 1, 0.75], scale: [0.85, 1.06, 1] }}
          transition={{ duration: 2.6, times: [0, 0.55, 1], ease: "easeInOut" }}
        />
      )}

      <CrystalSvg />

      {reduced
        ? null
        : PARTICLES.map((p, i) => (
            <motion.span
              key={i}
              data-particle=""
              aria-hidden="true"
              className="pointer-events-none absolute rounded-full bg-crystal shadow-[0_0_8px_2px_rgba(182,155,232,0.7)]"
              style={{ left: `${p.x}%`, top: `${p.y}%`, width: p.size, height: p.size }}
              initial={{ opacity: 0, y: 0 }}
              animate={{ opacity: [0, 1, 0], y: -p.rise }}
              transition={{ delay: p.delay, duration: p.duration, ease: "easeOut" }}
            />
          ))}
    </div>
  );
}

function CrystalSvg() {
  return (
    <svg aria-hidden="true" viewBox="0 0 200 240" className="relative size-full drop-shadow-[0_0_18px_rgba(182,155,232,0.45)]">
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
      {/* Đế */}
      <ellipse cx="96" cy="216" rx="64" ry="8" fill="#B69BE8" opacity="0.18" />
    </svg>
  );
}
