// Implements: FR-DRAW-002, BR-DRAW-003, BR-DRAW-004
// Module duy nhất sinh lá bài (R1): Fisher–Yates trên bản sao deck với nguồn CSPRNG, rút không hoàn lại.
import type { RandomSource } from "./random";
import { SPREAD_CONFIG, type SpreadType } from "./spread-config";

export type Orientation = "upright" | "reversed";

export type DrawnCard = {
  cardId: string;
  position: string;
  orientation: Orientation;
  displayOrder: number;
};

export function drawCards(deckCardIds: readonly string[], spread: SpreadType, rng: RandomSource): DrawnCard[] {
  const config = SPREAD_CONFIG[spread];
  if (deckCardIds.length < config.cardCount) {
    throw new Error(`deck has ${deckCardIds.length} cards, spread needs ${config.cardCount}`);
  }
  const shuffled = [...deckCardIds];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return config.positions.map((position, index) => ({
    cardId: shuffled[index],
    position: position.key,
    orientation: rng.int(2) === 0 ? "upright" : "reversed",
    displayOrder: index,
  }));
}
