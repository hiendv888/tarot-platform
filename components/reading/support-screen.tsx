// Implements: FR-UI-011, FR-DRAW-007 — màn hình hỗ trợ khi API trả 422 CRISIS_DETECTED (R4): thông điệp quan tâm,
// không có lá bài, mỗi kênh hỗ trợ là một liên kết `tel:` lớn, và lối về trang chủ. Dùng lại được cho follow-up.
"use client";

import { useEffect, useId, useRef } from "react";
import type { SupportLink } from "@/components/reading/api-client";
import { ButtonLink } from "@/components/ui/button";
import { readingSpreadText } from "@/lib/i18n/reading";
import { CRISIS_MESSAGE } from "@/modules/ai/support-resources";

const t = readingSpreadText.support;

export type SupportScreenProps = {
  /** Kênh hỗ trợ — lấy qua `crisisResourcesFrom(failure.details)` để luôn có danh sách hợp lệ. */
  resources: readonly SupportLink[];
  /** `h2` khi nhúng trong trang đã có `h1` (vd. trang kết quả khi follow-up bị chặn). */
  headingLevel?: "h1" | "h2";
  /** Đưa focus tới tiêu đề khi hiện ra để trình đọc màn hình đọc ngay. */
  focusOnMount?: boolean;
  homeHref?: string;
};

export function SupportScreen({ resources, headingLevel = "h1", focusOnMount = true, homeHref = "/" }: SupportScreenProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const Heading = headingLevel;

  useEffect(() => {
    if (focusOnMount) headingRef.current?.focus();
  }, [focusOnMount]);

  return (
    <section aria-labelledby={titleId} className="mx-auto w-full max-w-xl px-4 py-8 sm:py-12">
      <Heading
        id={titleId}
        ref={headingRef}
        tabIndex={-1}
        className="text-3xl text-text focus:outline-none sm:text-4xl"
      >
        {t.title}
      </Heading>
      <p className="mt-4 text-base text-text">{CRISIS_MESSAGE}</p>

      <ul aria-label={t.resourcesLabel} className="mt-6 grid gap-3">
        {resources.map((resource) => (
          <li key={`${resource.href}-${resource.label}`}>
            <a
              href={resource.href}
              className="flex min-h-16 items-center justify-between gap-4 rounded-2xl border border-gold/60 bg-surface px-5 py-4 text-text transition-colors hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-gold"
            >
              <span className="grid gap-0.5">
                <span className="text-lg font-semibold">{resource.label}</span>
                {resource.description ? (
                  <span className="text-sm text-text-muted">{resource.description}</span>
                ) : null}
              </span>
              <span className="shrink-0 text-2xl font-semibold tabular-nums text-gold">
                <span className="sr-only">{t.call} </span>
                {resource.number}
              </span>
            </a>
          </li>
        ))}
      </ul>

      <div className="mt-8">
        <ButtonLink href={homeHref} variant="secondary" size="lg">
          {t.home}
        </ButtonLink>
      </div>
    </section>
  );
}
