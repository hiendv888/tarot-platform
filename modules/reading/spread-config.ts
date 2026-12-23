// Implements: FR-DRAW-001, BR-DRAW-001, BR-DRAW-002
// Cấu hình spread tập trung, có version. Mọi service/component đọc số lá và vị trí từ đây.

export const SPREAD_CONFIG_VERSION = 1;

export const SPREAD_CONFIG = {
  one_card: {
    cardCount: 1,
    label: "Một lá",
    positions: [{ key: "message", label: "Thông điệp" }],
  },
  three_cards: {
    cardCount: 3,
    label: "Ba lá",
    positions: [
      { key: "past", label: "Quá khứ" },
      { key: "present", label: "Hiện tại" },
      { key: "future", label: "Tương lai" },
    ],
  },
} as const;

export type SpreadType = keyof typeof SPREAD_CONFIG;
export type PositionKey = (typeof SPREAD_CONFIG)[SpreadType]["positions"][number]["key"];
export const SPREAD_TYPES = Object.keys(SPREAD_CONFIG) as SpreadType[];

export function isSpreadType(value: string): value is SpreadType {
  return Object.hasOwn(SPREAD_CONFIG, value);
}

export function positionLabel(spread: SpreadType, key: string): string {
  return SPREAD_CONFIG[spread].positions.find((p) => p.key === key)?.label ?? key;
}
