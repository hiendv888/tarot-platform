// Implements: FR-HIST-007, FR-HIST-009, FR-SEC-005 — /history: tiêu đề + khung chờ là static shell; trang đầu lịch sử
// của trình duyệt hiện tại đọc trong <Suspense> (cookie lúc request). noindex: trang chứa dữ liệu riêng (R5).
import type { Metadata } from "next";
import { Suspense } from "react";
import { HistoryContent, HistorySkeleton } from "@/components/history/history-content";
import { historyText as t } from "@/lib/i18n/history";
import { noindexMetadata } from "@/lib/seo";

export const metadata: Metadata = noindexMetadata({ title: t.metaTitle });

export default function HistoryPage() {
  return (
    <section aria-labelledby="history-title" className="mx-auto grid w-full max-w-3xl gap-6 px-4 py-8 sm:py-12">
      <div className="grid gap-2">
        <h1 id="history-title" className="text-3xl text-text sm:text-4xl">
          {t.title}
        </h1>
        <p className="text-text-muted">{t.lead}</p>
      </div>
      <Suspense fallback={<HistorySkeleton />}>
        <HistoryContent />
      </Suspense>
    </section>
  );
}
