// Implements: FR-UI-001, FR-UI-002 — trang chủ tối giản (khung tạm); trang chủ đầy đủ thuộc T-022.
import { ButtonLink } from "@/components/ui/button";
import { vi as t } from "@/lib/i18n/vi";

export default function Home() {
  return (
    <section className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-6 px-4 py-16 text-center sm:px-6">
      <h1 className="text-4xl text-text sm:text-5xl">{t.home.title}</h1>
      <p className="max-w-prose text-base text-text-muted">{t.home.lead}</p>
      <ButtonLink href="/reading/new" size="lg">
        {t.home.cta}
      </ButtonLink>
    </section>
  );
}
