// Implements: FR-SEC-002, FR-SEC-003, FR-SEC-009
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AppError } from "@/lib/http/errors";
import { parseJson, withApi } from "@/lib/http/handler";
import { ConfigError } from "@/lib/config";

afterEach(() => vi.restoreAllMocks());
const ctx = { params: Promise.resolve({}) };

function req(method: string, headers: Record<string, string> = {}, body?: unknown) {
  return new Request("https://tarot.example/api/v1/x", {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe("withApi", () => {
  it("maps ZodError from parseJson to 400 VALIDATION_ERROR", async () => {
    const h = withApi(async ({ req }) => {
      await parseJson(req, z.object({ q: z.string().min(3) }));
      return Response.json({ ok: true });
    });
    const res = await h(req("POST", { origin: "https://tarot.example" }, { q: "a" }), ctx);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
  });

  it("maps invalid JSON to 400", async () => {
    const h = withApi(async ({ req }) => {
      await parseJson(req, z.object({}));
      return Response.json({});
    });
    const bad = new Request("https://tarot.example/api/v1/x", { method: "POST", body: "{nope", headers: { origin: "https://tarot.example" } });
    expect((await h(bad, ctx)).status).toBe(400);
  });

  it("maps AppError to its status and envelope with details", async () => {
    const h = withApi(async () => {
      throw new AppError("RATE_LIMITED", { retryAfterSec: 30 });
    });
    const res = await h(req("GET"), ctx);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("30");
    const body = await res.json();
    expect(body.error.code).toBe("RATE_LIMITED");
  });

  it("maps unknown errors to 500 without leaking internals", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const h = withApi(async () => {
      throw new Error("prisma: connection refused at db.internal:5432 with secret xyz");
    });
    const res = await h(req("GET"), ctx);
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).toContain("INTERNAL_ERROR");
    expect(text).not.toMatch(/prisma|xyz|at /);
  });

  it("maps ConfigError to 503 SERVICE_UNAVAILABLE", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const h = withApi(async () => {
      throw new ConfigError(["ANONYMOUS_SESSION_SECRET"]);
    });
    const res = await h(req("GET"), ctx);
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("SERVICE_UNAVAILABLE");
  });

  it("rejects cross-origin mutations with 403 CSRF_REJECTED before running the handler", async () => {
    const fn = vi.fn(async () => Response.json({}));
    const h = withApi(fn);
    const res = await h(req("POST", { origin: "https://evil.example" }, {}), ctx);
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("CSRF_REJECTED");
    expect(fn).not.toHaveBeenCalled();
  });

  it("rejects mutations without Origin when Sec-Fetch-Site is cross-site", async () => {
    const h = withApi(async () => Response.json({}));
    const res = await h(req("DELETE", { "sec-fetch-site": "cross-site" }), ctx);
    expect(res.status).toBe(403);
  });

  it("allows same-origin mutations and does not check GET", async () => {
    const h = withApi(async () => Response.json({ ok: true }));
    expect((await h(req("POST", { origin: "https://tarot.example" }, {}), ctx)).status).toBe(200);
    expect((await h(req("GET", { origin: "https://evil.example" }), ctx)).status).toBe(200);
  });

  it("sets an x-request-id header", async () => {
    const h = withApi(async () => Response.json({}));
    const res = await h(req("GET"), ctx);
    expect(res.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
  });
});
