// Implements: FR-ADM-001, FR-ADM-002, FR-ADM-003, FR-ANA-002
// /admin — dashboard chi phí và chất lượng AI. proxy.ts chặn Basic auth trước; trang kiểm lại từ header
// (defense in depth) bên trong <Suspense> vì headers()/searchParams là dữ liệu runtime. noindex (FR-CONT-006).
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { MetricsDashboard, RangeSwitch } from "@/components/admin/metrics-dashboard";
import { noindexMetadata } from "@/lib/seo";
import { loadAdminMetrics } from "@/modules/analytics/dashboard";
import { METRICS_RANGES, type MetricsRange } from "@/modules/analytics/metrics";
import { checkAdminRequest } from "@/modules/security/admin-guard";

export const metadata: Metadata = noindexMetadata({ title: "Quản trị" });

const DEFAULT_RANGE: MetricsRange = "7d";

function parseRange(value: string | string[] | undefined): MetricsRange {
  return METRICS_RANGES.find((range) => range === value) ?? DEFAULT_RANGE;
}

type SearchParams = PageProps<"/admin">["searchParams"];

export default function AdminPage({ searchParams }: PageProps<"/admin">) {
  return (
    <section aria-labelledby="admin-title" className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-10 sm:px-6 sm:py-14">
      <header className="flex flex-col gap-3">
        <h1 id="admin-title" className="text-4xl text-text sm:text-5xl">
          Quản trị AI
        </h1>
        <p className="max-w-prose text-text-muted">
          Chi phí và chất lượng lời gọi AI. Chỉ số liệu tổng hợp — không hiển thị câu hỏi, nội dung luận giải hay
          định danh người dùng.
        </p>
      </header>
      <Suspense fallback={<p role="status" className="text-text-muted">Đang tải số liệu…</p>}>
        <AdminDashboard searchParams={searchParams} />
      </Suspense>
    </section>
  );
}

async function AdminDashboard({ searchParams }: { searchParams: SearchParams }) {
  const authorization = (await headers()).get("authorization");
  if (checkAdminRequest(authorization) !== "ok") notFound();
  const range = parseRange((await searchParams).range);
  // Cửa sổ thời gian tính từ `new Date()`: chỉ được đọc khi đã có request thật (partialPrefetching bật).
  await connection();
  const metrics = await loadAdminMetrics(range);
  return (
    <div className="flex flex-col gap-6">
      <RangeSwitch active={range} />
      <MetricsDashboard metrics={metrics} />
    </div>
  );
}
