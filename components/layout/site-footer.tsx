// Implements: FR-UI-001, FR-READ-012 — footer chung: giới thiệu ngắn, link quyền riêng tư, tuyên bố tham khảo.
import Link from "next/link";
import { vi as t } from "@/lib/i18n/vi";

const linkClass = "inline-flex min-h-11 items-center rounded-md text-text-muted underline hover:text-text";

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-line/60">
      <div className="mx-auto grid w-full max-w-5xl gap-4 px-4 py-8 text-sm sm:px-6">
        <p className="max-w-prose text-text-muted">{t.footer.intro}</p>
        <nav aria-label={t.footer.linksLabel}>
          <ul className="flex flex-wrap gap-x-6">
            <li>
              <Link href="/about" className={linkClass}>{t.nav.about}</Link>
            </li>
            <li>
              <Link href="/privacy" className={linkClass}>{t.footer.privacy}</Link>
            </li>
          </ul>
        </nav>
        <p className="text-text-muted">{t.disclaimer}</p>
      </div>
    </footer>
  );
}
