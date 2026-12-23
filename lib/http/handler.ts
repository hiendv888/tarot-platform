// Implements: FR-SEC-002, FR-SEC-003, FR-SEC-009
// Lớp chung cho mọi route handler /api/v1: request id, kiểm origin cho mutation, parse Zod, map lỗi.
import { randomUUID } from "node:crypto";
import { ZodError, type ZodType } from "zod";
import { ConfigError } from "@/lib/config";
import { log } from "@/lib/log";
import { AppError } from "./errors";
import { errorResponse, jsonError } from "./response";
import { getClientIp } from "./ip";

const MUTATIONS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export type ApiContext<P> = { req: Request; params: P; requestId: string; ip: string };
type RouteContext<P> = { params: Promise<P> };

class InvalidJsonError extends Error {}

/** Parse body JSON theo schema; lỗi parse hoặc schema → 400 VALIDATION_ERROR. */
export async function parseJson<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    const text = await req.text();
    raw = text.trim() === "" ? {} : JSON.parse(text);
  } catch {
    throw new InvalidJsonError("invalid json");
  }
  return schema.parse(raw);
}

export function parseQuery<T>(req: Request, schema: ZodType<T>): T {
  const params = Object.fromEntries(new URL(req.url).searchParams.entries());
  return schema.parse(params);
}

function allowedOrigins(req: Request): Set<string> {
  const origins = new Set<string>([new URL(req.url).origin]);
  for (const v of [process.env.APP_URL, process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]) {
    if (!v) continue;
    try {
      origins.add(new URL(v.startsWith("http") ? v : `https://${v}`).origin);
    } catch {
      log.warn("config.invalid_origin", { route: "withApi" });
    }
  }
  return origins;
}

function isCrossSite(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (origin) return !allowedOrigins(req).has(origin);
  return req.headers.get("sec-fetch-site") === "cross-site";
}

export function withApi<P = Record<string, never>>(
  handler: (ctx: ApiContext<P>) => Promise<Response>,
) {
  return async (req: Request, routeCtx: RouteContext<P>): Promise<Response> => {
    const requestId = randomUUID();
    const route = new URL(req.url).pathname;
    let res: Response;
    try {
      if (MUTATIONS.has(req.method) && isCrossSite(req)) {
        res = jsonError("CSRF_REJECTED");
      } else {
        const params = (await routeCtx?.params) ?? ({} as P);
        res = await handler({ req, params, requestId, ip: getClientIp(req) });
      }
    } catch (err) {
      res = toErrorResponse(err, { requestId, route, method: req.method });
    }
    res.headers.set("x-request-id", requestId);
    return res;
  };
}

function toErrorResponse(err: unknown, meta: { requestId: string; route: string; method: string }): Response {
  if (err instanceof AppError) return errorResponse(err);
  if (err instanceof ZodError || err instanceof InvalidJsonError) {
    const fields = err instanceof ZodError ? [...new Set(err.issues.map((i) => i.path.join(".")))] : [];
    return jsonError("VALIDATION_ERROR", fields.length ? { details: { fields } } : {});
  }
  if (err instanceof ConfigError) {
    log.error("config.invalid", { ...meta, errorName: "ConfigError", count: err.missing.length });
    return jsonError("SERVICE_UNAVAILABLE");
  }
  // Không log message gốc: lỗi Prisma/OpenAI có thể chứa giá trị dữ liệu (R5).
  log.error("api.unhandled_error", { ...meta, errorName: err instanceof Error ? err.name : typeof err });
  return jsonError("INTERNAL_ERROR");
}
