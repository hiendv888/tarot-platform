// Implements: FR-READ-016
// Ranh giới ngày tính quota AI theo giờ Việt Nam (UTC+7, không DST).
import { describe, expect, it } from "vitest";
import { secondsUntilNextVietnamDay, startOfVietnamDay } from "@/modules/ai/cost-guard";

describe("cost guard — Vietnam day boundary", () => {
  it("00:30 VN on Dec 24 (17:30Z Dec 23) starts the day at 17:00Z Dec 23", () => {
    expect(startOfVietnamDay(new Date("2026-12-23T17:30:00.000Z")).toISOString()).toBe("2026-12-23T17:00:00.000Z");
  });

  it("23:59 VN on Dec 23 (16:59Z) still belongs to Dec 23 VN, which started 17:00Z Dec 22", () => {
    expect(startOfVietnamDay(new Date("2026-12-23T16:59:59.999Z")).toISOString()).toBe("2026-12-22T17:00:00.000Z");
  });

  it("exactly midnight VN is the start of the new day", () => {
    expect(startOfVietnamDay(new Date("2026-12-23T17:00:00.000Z")).toISOString()).toBe("2026-12-23T17:00:00.000Z");
  });

  it("retry-after counts seconds to the next VN midnight", () => {
    expect(secondsUntilNextVietnamDay(new Date("2026-12-23T16:00:00.000Z"))).toBe(3600);
    expect(secondsUntilNextVietnamDay(new Date("2026-12-23T17:00:00.000Z"))).toBe(86_400);
  });
});
