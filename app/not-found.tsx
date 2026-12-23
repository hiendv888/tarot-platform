// Implements: FR-UI-001 — trang 404 tiếng Việt (Server Component: root not-found đi kèm mọi route).
import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { vi as t } from "@/lib/i18n/vi";

export const metadata: Metadata = {
  title: t.errors.notFoundTitle,
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <section className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-5 px-4 py-16 text-center">
      <p className="font-heading text-6xl text-crystal" aria-hidden="true">
        404
      </p>
      <h1 className="text-3xl text-text">{t.errors.notFoundTitle}</h1>
      <p className="text-text-muted">{t.errors.notFoundBody}</p>
      <div className="flex flex-wrap justify-center gap-3">
        <ButtonLink href="/">{t.common.backHome}</ButtonLink>
        <ButtonLink href="/reading/new" variant="secondary">
          {t.common.startReading}
        </ButtonLink>
      </div>
    </section>
  );
}
