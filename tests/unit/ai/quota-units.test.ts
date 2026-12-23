// Implements: FR-READ-016, FR-READ-022
// Lượt quota mỗi attempt luận giải theo số lá: 1–6 lá = 1, 7–10 lá = 2 (review fix T-046 — quota có trọng số).
import { describe, expect, it } from "vitest";
import { quotaUnitsFor } from "@/modules/ai/quota-units";

describe("quotaUnitsFor — weighted AI quota per attempt", () => {
  it.each([
    [1, 1],
    [3, 1],
    [4, 1],
    [6, 1],
    [7, 2],
    [10, 2],
  ])("%i card(s) -> %i quota unit(s)", (cards, units) => {
    expect(quotaUnitsFor(cards)).toBe(units);
  });
});
