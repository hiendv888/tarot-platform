// Implements: FR-CONT-001 — CTA của khối "Lá bài hôm nay".
// Hiện tại dẫn tới /reading/new. T-029 thay riêng component này bằng nút client gọi daily API;
// DailyCardSection và trang chủ không phải đổi.
import { ButtonLink } from "@/components/ui/button";
import { homePage } from "@/lib/i18n/pages";

export function DailyCardCta() {
  return <ButtonLink href="/reading/new">{homePage.daily.cta}</ButtonLink>;
}
