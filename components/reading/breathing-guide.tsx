// Implements: FR-UI-003, FR-UI-006 — hướng dẫn thở hít 4s – giữ 4s – thở ra 6s, nhắc tập trung vào câu hỏi.
// Màn chuẩn bị năng lượng luôn chuyển động (INPUT 2026-12-23): vòng tròn luôn co giãn theo nhịp.
"use client";

import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { BREATH_CYCLE_MS, BREATH_PATTERN, breathPhaseAt } from "@/components/reading/breathing";
import { vi } from "@/lib/i18n/vi";

const t = vi.readingNew.breathing;
const TICK_MS = 200;
// Mốc keyframe của vòng tròn: to dần khi hít, đứng yên khi giữ, nhỏ dần khi thở ra.
const RING_TIMES = [0, BREATH_PATTERN[0].ms / BREATH_CYCLE_MS, (BREATH_PATTERN[0].ms + BREATH_PATTERN[1].ms) / BREATH_CYCLE_MS, 1];

export function BreathingGuide() {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    // Đồng hồ bắt đầu cùng lúc với animation của vòng tròn (sau khi hydrate).
    const start = performance.now();
    const id = window.setInterval(() => setElapsed(performance.now() - start), TICK_MS);
    return () => window.clearInterval(id);
  }, []);

  const { phase, secondsLeft } = breathPhaseAt(elapsed);

  return (
    <div data-testid="breathing-guide" className="flex flex-col items-center gap-3">
      <div aria-hidden="true" className="flex items-center gap-4">
        <div className="relative grid size-14 place-items-center">
          <motion.span
            data-breath-ring="animated"
            className="absolute inset-0 rounded-full border border-crystal/70 bg-crystal/15"
            initial={{ scale: 0.55 }}
            animate={{ scale: [0.55, 1, 1, 0.55] }}
            transition={{ duration: BREATH_CYCLE_MS / 1_000, times: RING_TIMES, ease: "easeInOut", repeat: Infinity }}
          />
        </div>
        <p className="min-w-36 text-left font-heading text-2xl text-text">
          {t[phase]} <span className="tabular-nums text-crystal">{secondsLeft}</span>
        </p>
      </div>
      <p className="max-w-xs text-sm text-text-muted">{t.rhythm}</p>
    </div>
  );
}
