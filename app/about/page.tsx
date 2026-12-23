// Implements: FR-CONT-002, FR-CONT-004 — /about: giới thiệu, hướng dẫn từng bước, tuyên bố chỉ mang tính
// tham khảo (R3) kèm kênh hỗ trợ (R4), nguồn nội dung. Prerender tĩnh.
import type { Metadata } from "next";
import Link from "next/link";
import { BulletList, ContentPage, ContentSection } from "@/components/content/content-page";
import { ButtonLink } from "@/components/ui/button";
import { aboutPage } from "@/lib/i18n/pages";
import { vi as t } from "@/lib/i18n/vi";
import { pageMetadata } from "@/lib/seo";
import { SUPPORT_RESOURCES } from "@/modules/ai/support-resources";

export const ensureStatic = "navigation";

export const metadata: Metadata = pageMetadata({
  title: aboutPage.meta.title,
  description: aboutPage.meta.description,
  path: "/about",
});

export default function AboutPage() {
  const { principles, guide, disclaimer, sources } = aboutPage;
  return (
    <ContentPage title={aboutPage.title} lead={aboutPage.lead}>
      <ContentSection id="principles-title" title={principles.title}>
        <BulletList items={principles.items} />
      </ContentSection>

      <ContentSection id="guide-title" title={guide.title}>
        <p className="text-text-muted">{guide.lead}</p>
        <ol className="flex flex-col gap-3">
          {guide.steps.map((step, index) => (
            <li key={step} className="flex items-start gap-4">
              <span
                aria-hidden="true"
                className="flex size-8 shrink-0 items-center justify-center rounded-full border border-gold/70 font-heading text-base lining-nums text-gold"
              >
                {index + 1}
              </span>
              <span className="pt-1 text-text-muted">{step}</span>
            </li>
          ))}
        </ol>
      </ContentSection>

      <ContentSection id="disclaimer-title" title={disclaimer.title}>
        <p className="rounded-xl border-l-4 border-crystal/70 bg-surface p-4 text-text">{t.disclaimer}</p>
        {disclaimer.body.map((paragraph) => (
          <p key={paragraph} className="text-text-muted">
            {paragraph}
          </p>
        ))}
        <p className="text-text">{disclaimer.supportLead}</p>
        <ul className="grid gap-3 sm:grid-cols-3">
          {SUPPORT_RESOURCES.map((resource) => (
            <li key={resource.number}>
              <a
                href={resource.href}
                className="flex min-h-11 flex-col rounded-xl border border-line bg-surface px-4 py-3 hover:border-line-strong"
              >
                <span className="font-heading text-2xl lining-nums text-text">{resource.number}</span>
                <span className="text-sm text-text-muted">{resource.label}</span>
              </a>
            </li>
          ))}
        </ul>
      </ContentSection>

      <ContentSection id="sources-title" title={sources.title}>
        <p className="text-text-muted">{sources.text}</p>
        <p className="text-text-muted">{sources.images}</p>
        <p>
          <Link href="/cards" className="inline-flex min-h-11 items-center rounded-md text-crystal underline hover:text-text">
            {sources.libraryLink}
          </Link>
        </p>
      </ContentSection>

      <div>
        <ButtonLink href="/reading/new" size="lg">
          {t.home.cta}
        </ButtonLink>
      </div>
    </ContentPage>
  );
}
