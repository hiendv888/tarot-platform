// Implements: FR-UI-007, FR-UI-008, FR-HIST-008, FR-READ-012 — /reading/result/{id}: static shell (khung chờ) +
// reading của owner đọc trong <Suspense> (cookie, params lúc request). noindex: trang chứa dữ liệu riêng (R5).
import type { Metadata } from "next";
import { Suspense } from "react";
import { OwnedReading, ReadingSkeleton } from "@/components/reading/owned-reading";
import { resultText as t } from "@/lib/i18n/result";
import { noindexMetadata } from "@/lib/seo";

export const metadata: Metadata = noindexMetadata({ title: t.metaTitle });

export default function ReadingResultPage({ params }: PageProps<"/reading/result/[id]">) {
  return (
    <Suspense fallback={<ReadingSkeleton />}>
      <OwnedReading params={params} />
    </Suspense>
  );
}
