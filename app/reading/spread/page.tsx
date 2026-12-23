// Implements: FR-UI-005, FR-UI-006, FR-UI-009, FR-UI-011 — /reading/spread: static shell + client component, noindex
// (trang riêng). Không đọc dữ liệu server; câu hỏi nháp nằm trong sessionStorage của tab (R5).
import type { Metadata } from "next";
import { readingSpreadText as t } from "@/lib/i18n/reading";
import { SpreadFlow } from "./spread-flow";

export const metadata: Metadata = {
  title: t.metaTitle,
  robots: { index: false, follow: false },
};

export default function ReadingSpreadPage() {
  return <SpreadFlow />;
}
