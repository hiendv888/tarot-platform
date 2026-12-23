// Implements: FR-DRAW-002
// Nguồn ngẫu nhiên cho rút bài. Production luôn là CSPRNG (node:crypto) — R1.
import { randomInt } from "node:crypto";

export interface RandomSource {
  /** Số nguyên đều trong [0, maxExclusive). */
  int(maxExclusive: number): number;
}

export const cryptoRandomSource: RandomSource = {
  int: (maxExclusive) => randomInt(maxExclusive),
};
