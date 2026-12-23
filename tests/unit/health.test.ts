// Implements: FR-OPS-005
import { describe, expect, it } from "vitest";
import { computeHealth } from "@/lib/health";

const ok = async () => true;
const fail = async () => {
  throw new Error("connection refused db.internal password=xyz");
};

describe("health", () => {
  it("is ok when db and deck are ok", async () => {
    const h = await computeHealth({ pingDb: ok, deckComplete: () => true, aiEnabled: () => true });
    expect(h).toEqual({ httpStatus: 200, body: { status: "ok", db: "ok", deck: "ok", ai: "ok" } });
  });

  it("is degraded with 503 when the db check fails, without leaking the error", async () => {
    const h = await computeHealth({ pingDb: fail, deckComplete: () => true, aiEnabled: () => true });
    expect(h.httpStatus).toBe(503);
    expect(h.body).toMatchObject({ status: "degraded", db: "degraded" });
    expect(JSON.stringify(h.body)).not.toMatch(/password|internal/);
  });

  it("times out a hanging db check", async () => {
    const hang = () => new Promise<boolean>(() => {});
    const h = await computeHealth({ pingDb: hang, deckComplete: () => true, aiEnabled: () => true, timeoutMs: 20 });
    expect(h.body.db).toBe("degraded");
  });

  it("reports an incomplete deck as degraded and missing AI as not_configured (still 200)", async () => {
    const h1 = await computeHealth({ pingDb: ok, deckComplete: () => false, aiEnabled: () => true });
    expect(h1).toMatchObject({ httpStatus: 503, body: { deck: "degraded" } });
    const h2 = await computeHealth({ pingDb: ok, deckComplete: () => true, aiEnabled: () => false });
    expect(h2).toMatchObject({ httpStatus: 200, body: { status: "ok", ai: "not_configured" } });
  });
});
