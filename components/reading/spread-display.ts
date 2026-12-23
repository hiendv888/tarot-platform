// Implements: FR-UI-014, FR-UI-015 — logic thuần về cách hiển thị một spread trên bước lật bài và trang kết quả: spread
// từ 4 lá dùng SpreadLayout (hình của spread, nhãn vị trí từ SPREAD_CONFIG), spread 1–3 lá giữ hàng lá cũ (reading cũ
// trông như trước); ghép lá đã rút vào vị trí theo key; câu chờ luận giải dài hơn cho spread chuyên sâu.
// R1: chỉ trình bày lá server đã trả — không chọn, không đổi, không đoán lá cho vị trí thiếu.
import type { ReadingCard } from "@/components/reading/api-client";
import { resultText } from "@/lib/i18n/result";
import { SPREAD_CONFIG, type SpreadType } from "@/modules/reading/spread-config";

/** Từ số lá này trở lên, kết quả bố trí theo `layout` của spread; dưới đó giữ hàng lá hiện có. */
export const SPREAD_LAYOUT_MIN_CARDS = 4;

/**
 * `true` khi spread có ≥ 4 vị trí và reading có đúng số lá của spread. Số lá lệch (dữ liệu bất thường) ⇒ hàng lá cũ,
 * vốn hiển thị mọi lá theo thứ tự mà không cần ghép vị trí.
 */
export function usesSpreadLayout(spread: SpreadType, cardCount: number): boolean {
  const expected = SPREAD_CONFIG[spread].cardCount;
  return expected >= SPREAD_LAYOUT_MIN_CARDS && cardCount === expected;
}

/**
 * Lá theo đúng thứ tự vị trí của SPREAD_CONFIG (index k ↔ vị trí k của SpreadLayout), ghép theo `position` key mà server
 * đã lưu. Vị trí không có lá ⇒ `null` (ô trống), không lấy lá khác bù vào.
 */
export function cardsByPosition<T extends Pick<ReadingCard, "position">>(spread: SpreadType, cards: readonly T[]): (T | null)[] {
  return SPREAD_CONFIG[spread].positions.map((position) => cards.find((card) => card.position === position.key) ?? null);
}

export function isDeepSpread(spread: SpreadType): boolean {
  return SPREAD_CONFIG[spread].group === "deep";
}

/** Câu trạng thái khi đang luận giải: spread chuyên sâu báo có thể mất tới một phút. */
export function interpretingMessage(spread: SpreadType): string {
  return isDeepSpread(spread) ? resultText.status.interpretingDeep : resultText.status.interpreting;
}
