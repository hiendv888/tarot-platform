// Implements: FR-DRAW-008
// Ngày của daily reading tính theo giờ Asia/Ho_Chi_Minh (UTC+7), không theo giờ server.
import { describe, expect, it } from "vitest";
import { DAILY_QUESTION, vnDate } from "@/modules/reading/daily";

describe("daily vn date", () => {
  it("rolls over to the next day at 23:30 UTC (06:30 in Vietnam)", () => {
    expect(vnDate(new Date("2026-12-23T23:30:00.000Z"))).toBe("2026-12-24");
  });

  it("switches exactly at 17:00 UTC = midnight in Vietnam", () => {
    expect(vnDate(new Date("2026-12-23T16:59:59.999Z"))).toBe("2026-12-23");
    expect(vnDate(new Date("2026-12-23T17:00:00.000Z"))).toBe("2026-12-24");
    expect(vnDate(new Date("2026-12-23T00:00:00.000Z"))).toBe("2026-12-23");
  });

  it("crosses month and year boundaries", () => {
    expect(vnDate(new Date("2026-12-31T17:00:00.000Z"))).toBe("2027-01-01");
    expect(vnDate(new Date("2027-02-28T18:00:00.000Z"))).toBe("2027-03-01");
  });

  it("uses the fixed daily question from FR-DRAW-008", () => {
    expect(DAILY_QUESTION).toBe("Thông điệp cho hôm nay của tôi là gì?");
  });
});
