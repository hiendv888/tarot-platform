// Implements: FR-UI-001, FR-UI-002, FR-UI-009 — header chung: logo + nav chính, mobile-first (nav xuống dòng, không cuộn ngang).
import Link from "next/link";
import { vi as t } from "@/lib/i18n/vi";

export const NAV_ITEMS = [
  { href: "/reading/new", label: t.nav.reading },
  { href: "/cards", label: t.nav.cards },
  { href: "/history", label: t.nav.history },
  { href: "/about", label: t.nav.about },
] as const;

const linkClass =
  "inline-flex min-h-11 items-center rounded-md px-2 text-sm text-text-muted transition-colors hover:text-text";

export function SiteHeader() {
  return (
    <header className="border-b border-line/60">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2 sm:px-6">
        <Link
          href="/"
          className="inline-flex min-h-11 items-center gap-2 rounded-md font-heading text-2xl font-semibold text-text"
        >
          <CrystalMark />
          {t.brand.name}
        </Link>
        <nav aria-label={t.nav.label} className="-mx-2 sm:mx-0">
          <ul className="flex flex-wrap items-center gap-x-1 sm:gap-x-3">
            {NAV_ITEMS.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className={linkClass}>{item.label}</Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  );
}

function CrystalMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 text-crystal" fill="none">
      <path d="M12 2 18 9 12 22 6 9Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M6 9h12M12 2v20" stroke="currentColor" strokeWidth="1" strokeOpacity="0.6" />
    </svg>
  );
}
