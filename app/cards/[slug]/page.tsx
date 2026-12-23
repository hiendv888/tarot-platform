// Implements: FR-DECK-011, FR-CONT-004 — /cards/{slug}: SSG 78 trang từ catalog, metadata riêng từng lá,
// slug lạ → notFound() (404). `ensureStatic = "navigation"`: slug ngoài danh sách được render trọn trước khi
// phản hồi nên notFound() giữ được HTTP 404 (Cache Components không có `dynamicParams = false`).
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CardDetail } from "@/components/tarot/card-detail";
import { vi as t } from "@/lib/i18n/vi";
import { noindexMetadata } from "@/lib/seo";
import { cardMetadata } from "@/lib/tarot/card-seo";
import { findCard, getCompleteCatalog } from "@/modules/tarot";

export const ensureStatic = "navigation";

export function generateStaticParams(): { slug: string }[] {
  return getCompleteCatalog().cards.map((card) => ({ slug: card.slug }));
}

export async function generateMetadata({ params }: PageProps<"/cards/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const card = findCard(slug);
  if (!card) return noindexMetadata({ title: t.errors.notFoundTitle });
  return cardMetadata(card);
}

export default async function CardPage({ params }: PageProps<"/cards/[slug]">) {
  const { slug } = await params;
  const card = findCard(slug);
  if (!card) notFound();
  return <CardDetail card={card} />;
}
