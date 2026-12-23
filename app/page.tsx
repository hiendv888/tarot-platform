// Implements: FR-CONT-001, FR-CONT-004 — trang chủ: hero + CTA, giới thiệu tarot, hai kiểu trải bài,
// lá bài hôm nay, cách thức hoạt động. Prerender tĩnh, không cookie/DB/AI (NFR-PERF-003).
import type { Metadata } from "next";
import { DailyCardSection } from "@/components/home/daily-card-section";
import { ClosingCta, HomeHero, HowItWorks, SpreadsOverview, TarotIntro } from "@/components/home/home-sections";
import { homePage } from "@/lib/i18n/pages";
import { pageMetadata } from "@/lib/seo";

/** Build fail nếu trang chủ bắt đầu cần render theo request (cookie, DB, fetch không cache). */
export const ensureStatic = "navigation";

export const metadata: Metadata = pageMetadata({
  title: homePage.meta.title,
  description: homePage.meta.description,
  path: "/",
  absoluteTitle: true,
});

export default function Home() {
  return (
    <>
      <HomeHero />
      <TarotIntro />
      <SpreadsOverview />
      <DailyCardSection />
      <HowItWorks />
      <ClosingCta />
    </>
  );
}
