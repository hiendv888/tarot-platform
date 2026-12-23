// Implements: FR-USER-007
import { describe, expect, it } from "vitest";
import { preferencesPatchSchema, readPreferences } from "@/modules/user/preferences";

describe("preferences schema", () => {
  it("accepts only reduceMotion:boolean and defaultSpread among the configured spreads", () => {
    expect(preferencesPatchSchema.parse({})).toEqual({});
    expect(preferencesPatchSchema.parse({ reduceMotion: true, defaultSpread: "one_card" })).toEqual({ reduceMotion: true, defaultSpread: "one_card" });
    for (const bad of [{ isAdmin: true }, { user_id: "x" }, { reduceMotion: 1 }, { defaultSpread: "custom" }, null, []]) {
      expect(preferencesPatchSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("reads stored JSON leniently: drops unknown keys and invalid values", () => {
    expect(readPreferences({ reduceMotion: false, legacy: 1 })).toEqual({ reduceMotion: false });
    expect(readPreferences({ reduceMotion: "yes", defaultSpread: "three_cards" })).toEqual({ defaultSpread: "three_cards" });
    expect(readPreferences(null)).toEqual({});
    expect(readPreferences([1, 2])).toEqual({});
    expect(readPreferences("x")).toEqual({});
  });
});
