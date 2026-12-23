// Implements: FR-CONT-001 — khối "Lá bài hôm nay" trên trang chủ (tĩnh, không gọi API khi render).
// Contract: `cta` thay nút mặc định (DailyCardCta). T-029 nối daily API bằng cách sửa DailyCardCta
// hoặc truyền `cta` từ app/page.tsx.
import Image from "next/image";
import type { ReactNode } from "react";
import { DailyCardCta } from "@/components/home/daily-card-cta";
import { homePage } from "@/lib/i18n/pages";

export type DailyCardSectionProps = {
  /** Nút hành động của khối; mặc định là link tới /reading/new. */
  cta?: ReactNode;
};

export function DailyCardSection({ cta }: DailyCardSectionProps) {
  const copy = homePage.daily;
  return (
    <section aria-labelledby="daily-card-title" className="mx-auto w-full max-w-5xl px-4 py-12 sm:px-6 sm:py-16">
      <div className="flex flex-col items-center gap-8 rounded-3xl border border-line bg-surface px-5 py-8 text-center sm:flex-row sm:px-10 sm:text-left">
        <div className="relative shrink-0" aria-hidden="true">
          <div className="absolute -inset-4 rounded-full bg-crystal/25 blur-2xl motion-safe:animate-pulse" />
          <Image
            src="/tarot/card-back.webp"
            alt=""
            width={600}
            height={1000}
            sizes="(min-width: 640px) 144px, 112px"
            className="relative h-auto w-28 rounded-xl border border-line-strong/60 shadow-lg sm:w-36"
          />
        </div>
        <div className="flex flex-col items-center gap-4 sm:items-start">
          <h2 id="daily-card-title" className="text-3xl text-text sm:text-4xl">
            {copy.title}
          </h2>
          <p className="max-w-prose text-text-muted">{copy.body}</p>
          {cta ?? <DailyCardCta />}
        </div>
      </div>
    </section>
  );
}
