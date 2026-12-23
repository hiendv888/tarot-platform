// Implements: FR-UI-001, FR-UI-006 — trạng thái chờ khi segment cần dữ liệu lúc request (vd. lịch sử, kết quả).
import { Skeleton } from "@/components/ui/skeleton";
import { vi as t } from "@/lib/i18n/vi";

export default function Loading() {
  return (
    <section aria-busy="true" className="mx-auto w-full max-w-2xl flex-1 px-4 py-12 sm:px-6">
      <p className="sr-only" role="status">
        {t.common.loading}
      </p>
      <Skeleton className="mb-6 h-9 w-2/3" />
      <Skeleton className="mb-3 h-4 w-full" />
      <Skeleton className="mb-3 h-4 w-11/12" />
      <Skeleton className="h-4 w-4/5" />
    </section>
  );
}
