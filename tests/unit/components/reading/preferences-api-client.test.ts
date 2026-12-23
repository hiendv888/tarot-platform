// Implements: FR-USER-007, FR-UI-006 — client PATCH /api/v1/users/me/preferences: body chỉ có `reduceMotion`, parse
// `{ preferences }` có kiểu, 401 (chưa có session) là lỗi có kiểu chứ không ném. Fetch giả, không gọi mạng thật.
import { describe, expect, it } from "vitest";
import { parsePreferences, updatePreferences } from "@/components/reading/api-client";
import { errorBody, scriptedFetch } from "@/tests/helpers/ui-fixtures";

describe("preferences api client", () => {
  it("PATCHes /api/v1/users/me/preferences with exactly { reduceMotion }", async () => {
    const fetch = scriptedFetch({ status: 200, body: { preferences: { reduceMotion: true } } });
    const result = await updatePreferences({ reduceMotion: true }, { fetch });
    expect(fetch.calls).toHaveLength(1);
    expect(fetch.calls[0].url).toBe("/api/v1/users/me/preferences");
    expect(fetch.calls[0].init.method).toBe("PATCH");
    expect(JSON.parse(String(fetch.calls[0].init.body))).toEqual({ reduceMotion: true });
    expect(result).toEqual({ ok: true, status: 200, data: { reduceMotion: true } });
  });

  it("never forwards extra keys smuggled into the patch object", async () => {
    const fetch = scriptedFetch({ status: 200, body: { preferences: { reduceMotion: false } } });
    const patch = { reduceMotion: false, isAdmin: true } as unknown as { reduceMotion: boolean };
    await updatePreferences(patch, { fetch });
    expect(JSON.parse(String(fetch.calls[0].init.body))).toEqual({ reduceMotion: false });
  });

  it("returns 401 without a session as a typed failure (no throw)", async () => {
    const fetch = scriptedFetch({ status: 401, body: errorBody("UNAUTHORIZED") });
    await expect(updatePreferences({ reduceMotion: true }, { fetch })).resolves.toMatchObject({
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
    });
  });

  it("parses stored preferences", () => {
    expect(parsePreferences({ preferences: {} })).toEqual({});
    expect(parsePreferences({ preferences: { reduceMotion: false, defaultSpread: "three_cards" } })).toEqual({
      reduceMotion: false,
      defaultSpread: "three_cards",
    });
  });

  it.each([
    ["no preferences object", {}],
    ["a non-boolean reduceMotion", { preferences: { reduceMotion: "yes" } }],
    ["an unknown spread", { preferences: { defaultSpread: "celtic_cross" } }],
    ["a non-object body", "ok"],
  ])("fails closed on %s", (_label, body) => {
    expect(parsePreferences(body)).toBeNull();
  });
});
