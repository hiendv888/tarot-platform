// Implements: FR-UI-003, FR-UI-006 — bước chuẩn bị: thạch anh, hướng dẫn thở; "Tôi đã sẵn sàng" và "Bỏ qua" dùng được
// ngay, không chờ animation. Đầu bước có công tắc "Giảm chuyển động" (tắt hạt sáng/glow trước khi chúng làm phiền).
// Bước này không gọi AI; công tắc chỉ best-effort PATCH preferences.
"use client";

import { ReduceMotionToggle } from "@/components/motion/reduce-motion-toggle";
import { BreathingGuide } from "@/components/reading/breathing-guide";
import { Crystal } from "@/components/tarot/crystal";
import { Button } from "@/components/ui/button";
import { vi } from "@/lib/i18n/vi";

const t = vi.readingNew.prepare;

export type PreparationStepProps = {
  /** Gọi khi người dùng bấm "Tôi đã sẵn sàng" hoặc "Bỏ qua". */
  onContinue: () => void;
};

export function PreparationStep({ onContinue }: PreparationStepProps) {
  return (
    <section
      aria-labelledby="prepare-title"
      className="mx-auto flex w-full max-w-md flex-col items-center gap-6 px-4 py-8 text-center sm:py-12"
    >
      <div className="grid gap-2">
        <h1 id="prepare-title" className="text-3xl text-text sm:text-4xl">
          {t.title}
        </h1>
        <p className="text-text-muted">{t.lead}</p>
        <ReduceMotionToggle appearance="link" />
      </div>
      <Crystal className="w-32 sm:w-40" />
      <BreathingGuide />
      <div className="flex w-full flex-col items-center gap-2 sm:flex-row sm:justify-center">
        <Button size="lg" onClick={onContinue} className="w-full sm:w-auto">
          {t.ready}
        </Button>
        <Button variant="ghost" onClick={onContinue}>
          {t.skip}
        </Button>
      </div>
    </section>
  );
}
