// Implements: FR-UI-003, FR-UI-004, FR-CONT-003 — /reading/new: static shell + client component, noindex (trang riêng).
import type { Metadata } from "next";
import { vi as t } from "@/lib/i18n/vi";
import { ReadingIntro } from "./reading-intro";

export const metadata: Metadata = {
  title: t.readingNew.metaTitle,
  robots: { index: false, follow: false },
};

export default function ReadingNewPage() {
  return <ReadingIntro />;
}
