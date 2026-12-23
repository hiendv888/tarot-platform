// Implements: FR-HIST-007, FR-HIST-001 — phần server của /history: đọc trang đầu (mới nhất trước) qua historyApi với
// userId lấy từ cookie session (R9). Không có session ⇒ trạng thái rỗng, không tạo user, không ghi cookie.
// Phải nằm trong <Suspense> vì đọc cookie lúc request (Cache Components).
import "server-only";
import { connection } from "next/server";
import { HistoryList } from "@/components/history/history-list";
import { HISTORY_PAGE_SIZE, parseReadingListPage } from "@/components/reading/api-client";
import { Skeleton } from "@/components/ui/skeleton";
import { getSessionUser } from "@/lib/http/session";
import { historyText as t } from "@/lib/i18n/history";
import { historyApi } from "@/modules/history/history-api";

export async function HistoryContent() {
  // Prerender dừng ở đây: session + DB chỉ đọc khi có request thật (không chạy lúc build, không có env bí mật).
  await connection();
  const user = await getSessionUser();
  if (!user) return <HistoryList initialPage={{ readings: [], next_cursor: null }} hasSession={false} />;
  // Snapshot hỏng ⇒ fail closed qua error boundary (R7). Message không chứa nội dung reading.
  const page = parseReadingListPage(await historyApi.list(user.id, { limit: HISTORY_PAGE_SIZE, order: "desc" }));
  if (!page) throw new Error("history payload invalid");
  return <HistoryList initialPage={page} hasSession />;
}

export function HistorySkeleton() {
  return (
    <div aria-busy="true" className="grid gap-4">
      <p className="sr-only" role="status">
        {t.loading}
      </p>
      <div className="flex gap-4">
        <Skeleton className="h-11 w-44" />
        <Skeleton className="h-11 w-36" />
      </div>
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-36 w-full rounded-2xl" />
      ))}
    </div>
  );
}
