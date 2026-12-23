// Implements: FR-CONT-001, FR-UI-001, FR-UI-002 — các khối tĩnh của trang chủ: hero, giới thiệu tarot,
// hai kiểu trải bài, cách thức hoạt động, CTA cuối trang. Server Component, không đọc cookie/DB/AI.
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { homePage } from "@/lib/i18n/pages";
import { vi as t } from "@/lib/i18n/vi";

const sectionClass = "mx-auto w-full max-w-5xl px-4 py-12 sm:px-6 sm:py-16";

export function HomeHero() {
  return (
    <section
      aria-labelledby="hero-title"
      className="relative isolate overflow-hidden bg-[radial-gradient(ellipse_at_top,rgba(182,155,232,0.16),transparent_65%)]"
    >
      <div className="mx-auto flex w-full max-w-3xl flex-col items-center gap-6 px-4 pb-14 pt-12 text-center sm:px-6 sm:pb-20 sm:pt-20">
        <CrystalGlow />
        <p className="text-sm uppercase tracking-[0.2em] text-crystal">{homePage.hero.eyebrow}</p>
        <h1 id="hero-title" className="text-4xl text-text sm:text-6xl">
          {t.home.title}
        </h1>
        <p className="max-w-prose text-base text-text-muted sm:text-lg">{t.home.lead}</p>
        <div className="flex flex-col items-center gap-3 sm:flex-row">
          <ButtonLink href="/reading/new" size="lg">
            {t.home.cta}
          </ButtonLink>
          <ButtonLink href="/cards" variant="ghost">
            {homePage.hero.secondaryCta}
          </ButtonLink>
        </div>
      </div>
    </section>
  );
}

function CrystalGlow() {
  return (
    <div aria-hidden="true" className="relative mb-2 flex size-24 items-center justify-center">
      <div className="absolute inset-0 rounded-full bg-crystal/30 blur-2xl motion-safe:animate-pulse" />
      <svg viewBox="0 0 48 64" className="relative h-20 w-auto text-crystal" fill="none">
        <path d="M24 2 42 22 24 62 6 22Z" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M6 22h36M24 2v60M15 22 24 2l9 20" stroke="currentColor" strokeWidth="1" strokeOpacity="0.55" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

export function TarotIntro() {
  const copy = homePage.intro;
  return (
    <section aria-labelledby="intro-title" className={sectionClass}>
      <div className="grid gap-8 md:grid-cols-[3fr_2fr] md:items-center">
        <div className="flex flex-col gap-4">
          <h2 id="intro-title" className="text-3xl text-text sm:text-4xl">
            {copy.title}
          </h2>
          {copy.paragraphs.map((paragraph) => (
            <p key={paragraph} className="max-w-prose text-text-muted">
              {paragraph}
            </p>
          ))}
        </div>
        <dl className="grid grid-cols-3 gap-3 text-center">
          <DeckFact value="78" label="lá bài" />
          <DeckFact value="22" label="Ẩn Chính" />
          <DeckFact value="56" label="Ẩn Phụ" />
        </dl>
      </div>
    </section>
  );
}

function DeckFact({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex flex-col-reverse rounded-2xl border border-line bg-surface px-2 py-4">
      <dt className="text-sm text-text-muted">{label}</dt>
      <dd className="font-heading text-4xl lining-nums text-crystal">{value}</dd>
    </div>
  );
}

export function SpreadsOverview() {
  const { oneCard, threeCards, title, lead } = homePage.spreads;
  return (
    <section aria-labelledby="spreads-title" className={sectionClass}>
      <h2 id="spreads-title" className="text-3xl text-text sm:text-4xl">
        {title}
      </h2>
      <p className="mt-3 max-w-prose text-text-muted">{lead}</p>
      <div className="mt-8 grid gap-5 md:grid-cols-2">
        <Card as="article" className="flex flex-col gap-5">
          <SpreadHeading title={oneCard.title} badge={oneCard.badge} />
          <MiniCards count={1} />
          <p className="text-text-muted">{oneCard.body}</p>
          <ul className="flex flex-col gap-1.5 text-sm text-text">
            {oneCard.points.map((point) => (
              <li key={point} className="flex items-start gap-2">
                <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-crystal" />
                {point}
              </li>
            ))}
          </ul>
        </Card>
        <Card as="article" className="flex flex-col gap-5">
          <SpreadHeading title={threeCards.title} badge={threeCards.badge} />
          <MiniCards count={3} />
          <p className="text-text-muted">{threeCards.body}</p>
          <ol className="grid grid-cols-3 gap-2 text-center text-sm text-text">
            {threeCards.positions.map((position) => (
              <li key={position} className="rounded-lg border border-line px-1 py-2">
                {position}
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </section>
  );
}

function SpreadHeading({ title, badge }: { title: string; badge: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h3 className="text-2xl text-text">{title}</h3>
      <span className="rounded-full border border-crystal/50 px-3 py-0.5 text-xs text-crystal">{badge}</span>
    </div>
  );
}

function MiniCards({ count }: { count: 1 | 3 }) {
  return (
    <div aria-hidden="true" className="flex h-24 items-end justify-center gap-3">
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className="h-20 w-12 rounded-md border border-line-strong/70 bg-[linear-gradient(160deg,#3B2D5E,#171326)] shadow-md transition-transform duration-300 motion-safe:hover:-translate-y-1"
        />
      ))}
    </div>
  );
}

export function HowItWorks() {
  const copy = homePage.howItWorks;
  return (
    <section aria-labelledby="how-title" className={sectionClass}>
      <h2 id="how-title" className="text-3xl text-text sm:text-4xl">
        {copy.title}
      </h2>
      <ol className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {copy.steps.map((step, index) => (
          <li key={step.title} className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-5">
            <span
              aria-hidden="true"
              className="flex size-9 items-center justify-center rounded-full border border-gold/70 font-heading text-lg lining-nums text-gold"
            >
              {index + 1}
            </span>
            <h3 className="text-xl text-text">{step.title}</h3>
            <p className="text-sm text-text-muted">{step.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function ClosingCta() {
  const copy = homePage.closing;
  return (
    <section aria-labelledby="closing-title" className={sectionClass}>
      <div className="flex flex-col items-center gap-5 text-center">
        <h2 id="closing-title" className="text-3xl text-text sm:text-4xl">
          {copy.title}
        </h2>
        <p className="max-w-prose text-text-muted">{copy.body}</p>
        <ButtonLink href="/reading/new" size="lg">
          {t.home.cta}
        </ButtonLink>
      </div>
    </section>
  );
}
