// Implements: FR-UI-003, FR-UI-006 — bước chuẩn bị: thạch anh luôn chuyển động, hướng dẫn thở; "Tôi đã sẵn sàng" và
// "Bỏ qua" dùng được ngay, không chờ animation (cũng là cách rời màn có chuyển động). Không có công tắc giảm chuyển
// động ở màn này (INPUT 2026-12-23). Bước này không gọi AI.
"use client";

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
      </div>
      <Crystal className="my-6 w-32 sm:w-40" />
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
