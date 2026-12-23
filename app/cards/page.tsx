// Implements: FR-DECK-010, FR-CONT-004 — /cards: 78 lá nhóm Ẩn Chính + 4 bộ, thumbnail, tên VI/EN, lọc theo tên.
// Server Component tĩnh: dựng summary từ catalog rồi chỉ truyền summary cho CardGrid (client).
import type { Metadata } from "next";
import { CardGrid } from "@/components/tarot/card-grid";
import { cardsPage } from "@/lib/i18n/cards";
import { pageMetadata } from "@/lib/seo";
import { buildLibraryGroups } from "@/lib/tarot/library";
import { getCompleteCatalog } from "@/modules/tarot";

export const ensureStatic = "navigation";

export const metadata: Metadata = pageMetadata({
  title: cardsPage.meta.title,
  description: cardsPage.meta.description,
  path: "/cards",
});

export default function CardsPage() {
  const groups = buildLibraryGroups(getCompleteCatalog().cards);
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-10 sm:px-6 sm:py-14">
      <header className="flex flex-col gap-3">
        <h1 className="text-4xl text-text sm:text-5xl">{cardsPage.title}</h1>
        <p className="max-w-prose text-text-muted">{cardsPage.lead}</p>
      </header>
      <CardGrid groups={groups} />
    </div>
  );
}
