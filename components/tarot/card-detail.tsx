// Implements: FR-DECK-011, FR-SEC-007 — nội dung trang /cards/{slug}: ảnh, tên VI/EN, từ khoá, ý nghĩa
// xuôi/ngược (tiếng Việt + trích nguyên văn tiếng Anh), mô tả, nguồn + giấy phép, nhãn bản dịch nháp.
// Server Component; mọi chuỗi dataset render bằng text node.
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button";
import { cardDetail as copy, cardGroupLabels } from "@/lib/i18n/cards";
import { vi as t } from "@/lib/i18n/vi";
import { groupIdOf } from "@/lib/tarot/library";
import type { Orientation, TarotCard } from "@/modules/tarot/catalog";

export type CardDetailProps = { card: TarotCard };

export function CardDetail({ card }: CardDetailProps) {
  const group = cardGroupLabels[groupIdOf(card)];
  const hasVi = card.meaningVi !== null && card.keywordsVi !== null;
  const ref = card.sourceReference;

  return (
    <article className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-10 sm:px-6 sm:py-14">
      <nav aria-label={copy.breadcrumbLabel}>
        <Link href="/cards" className="inline-flex min-h-11 items-center gap-2 rounded-md text-sm text-text-muted hover:text-text">
          <span aria-hidden="true">←</span>
          {copy.backToLibrary}
        </Link>
      </nav>

      <div className="grid gap-8 md:grid-cols-[minmax(0,300px)_1fr] md:items-start lg:gap-12">
        <figure className="mx-auto w-full max-w-[300px] md:sticky md:top-6">
          <div className="relative aspect-[7/12] overflow-hidden rounded-2xl border border-line-strong/60 bg-surface shadow-xl">
            <Image
              src={card.image}
              alt={copy.imageAlt(card.nameVi, card.nameEn)}
              fill
              preload
              sizes="(min-width: 768px) 300px, 80vw"
              className="object-cover"
            />
          </div>
          <figcaption className="mt-3 text-center text-xs text-text-muted">{copy.imageArtist}</figcaption>
        </figure>

        <div className="flex min-w-0 flex-col gap-8">
          <header className="flex flex-col gap-2">
            <p className="text-sm uppercase tracking-[0.15em] text-crystal">
              {group.title} · <span lang="en">{group.titleEn}</span>
              {card.arcana === "major" ? ` · ${copy.majorNumber(card.number)}` : null}
            </p>
            <h1 className="text-4xl text-text sm:text-5xl">{card.nameVi}</h1>
            <p lang="en" className="font-heading text-2xl text-text-muted">
              {card.nameEn}
            </p>
          </header>

          {hasVi && card.reviewStatus === "draft" ? (
            <Alert variant="info" role="note" title={copy.draftTitle}>
              {copy.draftBody}
            </Alert>
          ) : null}
          {!hasVi ? (
            <Alert variant="info" role="note" title={copy.noTranslationTitle}>
              {copy.noTranslationBody}
            </Alert>
          ) : null}

          <DetailSection id="keywords-title" title={copy.keywordsTitle}>
            <div className="grid gap-5 sm:grid-cols-2">
              <KeywordList card={card} orientation="upright" label={copy.upright} />
              <KeywordList card={card} orientation="reversed" label={copy.reversed} />
            </div>
          </DetailSection>

          <MeaningSection card={card} orientation="upright" id="meaning-upright-title" title={copy.meaningUprightTitle} />
          <MeaningSection card={card} orientation="reversed" id="meaning-reversed-title" title={copy.meaningReversedTitle} />

          {card.description.trim() !== "" ? (
            <DetailSection id="description-title" title={copy.descriptionTitle}>
              <p className="text-sm text-text-muted">{copy.descriptionNote}</p>
              <p lang="en" className="text-text">
                {card.description}
              </p>
            </DetailSection>
          ) : null}

          <DetailSection id="source-title" title={copy.sourceTitle}>
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[auto_1fr]">
              <dt className="text-text-muted">{copy.sourceText}</dt>
              <dd className="text-text">
                <ExternalLink href={ref.url}>
                  <cite lang="en">{ref.title}</cite>
                </ExternalLink>
                {` — ${ref.author}, ${ref.year}`}
              </dd>
              {ref.section ? (
                <>
                  <dt className="text-text-muted">{copy.sourceSection}</dt>
                  <dd lang="en" className="break-words text-text">
                    {ref.section}
                  </dd>
                </>
              ) : null}
              <dt className="text-text-muted">{copy.sourceLicense}</dt>
              <dd className="text-text">{ref.license}</dd>
              <dt className="text-text-muted">{copy.sourceImage}</dt>
              <dd className="text-text">
                {`${copy.imageArtist} — `}
                <ExternalLink href={card.imageSource}>{copy.imageSourceLink}</ExternalLink>
              </dd>
              <dt className="text-text-muted">{copy.imageLicense}</dt>
              <dd className="text-text">{card.imageLicense}</dd>
              <dt className="text-text-muted">{copy.contentVersion}</dt>
              <dd className="text-text">{card.contentVersion}</dd>
            </dl>
          </DetailSection>

          <p className="text-sm text-text-muted">{t.disclaimer}</p>
          <div>
            <ButtonLink href="/reading/new" size="lg">
              {t.common.startReading}
            </ButtonLink>
          </div>
        </div>
      </div>
    </article>
  );
}

function DetailSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-2xl text-text sm:text-3xl">
        {title}
      </h2>
      {children}
    </section>
  );
}

function KeywordList({ card, orientation, label }: { card: TarotCard; orientation: Orientation; label: string }) {
  const vi = card.keywordsVi?.[orientation] ?? null;
  const en = card.keywords[orientation];
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-4">
      <h3 className="text-lg text-text">{label}</h3>
      {vi ? (
        <ul className="flex flex-wrap gap-2">
          {vi.map((keyword) => (
            <li key={keyword} className="rounded-full border border-crystal/40 px-3 py-0.5 text-sm text-text">
              {keyword}
            </li>
          ))}
        </ul>
      ) : null}
      <p lang="en" className="text-sm text-text-muted">
        {en.join(", ")}
      </p>
    </div>
  );
}

function MeaningSection({
  card,
  orientation,
  id,
  title,
}: {
  card: TarotCard;
  orientation: Orientation;
  id: string;
  title: string;
}) {
  const vi = card.meaningVi?.[orientation] ?? null;
  const original = card.meaning[orientation];
  return (
    <DetailSection id={id} title={title}>
      {vi ? <p className="text-lg text-text">{vi}</p> : null}
      <figure className="flex flex-col gap-1 border-l-2 border-line-strong pl-4">
        <blockquote lang="en" className="text-text-muted">
          {original}
        </blockquote>
        <figcaption className="text-xs text-text-muted">
          {`${copy.originalLabel} — ${card.sourceReference.author}`}
        </figcaption>
      </figure>
    </DetailSection>
  );
}

/** Link nguồn từ dataset; chỉ http(s) mới thành `<a>`, giá trị lạ hiển thị dạng text. */
function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  if (!/^https?:\/\//i.test(href)) return <>{children}</>;
  return (
    <a href={href} rel="noopener noreferrer" className="text-crystal underline hover:text-text">
      {children}
    </a>
  );
}
