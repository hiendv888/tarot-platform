// Implements: FR-HIST-008, FR-UI-007, FR-READ-012 — /history/{id}: cùng view với trang kết quả (luận giải đã lưu, không
// gọi LLM khi đã COMPLETED); reading của người khác ⇒ 404. Link về lịch sử nằm trong static shell. noindex (R5).
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { OwnedReading, ReadingSkeleton } from "@/components/reading/owned-reading";
import { historyText as t } from "@/lib/i18n/history";
import { noindexMetadata } from "@/lib/seo";

export const metadata: Metadata = noindexMetadata({ title: t.detailMetaTitle });

export default function HistoryDetailPage({ params }: PageProps<"/history/[id]">) {
  return (
    <>
      <nav aria-label={t.title} className="mx-auto w-full max-w-3xl px-4 pt-6">
        <Link href="/history" className="text-sm text-crystal underline-offset-4 hover:text-text hover:underline">
          ← {t.title}
        </Link>
      </nav>
      <Suspense fallback={<ReadingSkeleton />}>
        <OwnedReading params={params} />
      </Suspense>
    </>
  );
}
