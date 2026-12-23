// Implements: FR-SEC-003
import { AppError, ERROR_CATALOG, type ErrorCode } from "./errors";

export function jsonOk<T>(data: T, init?: ResponseInit): Response {
  return Response.json(data, init);
}

export function noContent(init?: ResponseInit): Response {
  return new Response(null, { ...init, status: 204 });
}

export function jsonError(code: ErrorCode, opts: { message?: string; details?: Record<string, unknown> } = {}): Response {
  const { retryAfterSec, ...details } = (opts.details ?? {}) as Record<string, unknown> & { retryAfterSec?: number };
  const headers = new Headers();
  if (typeof retryAfterSec === "number") headers.set("retry-after", String(Math.max(1, Math.ceil(retryAfterSec))));
  const body: { error: { code: ErrorCode; message: string; details?: Record<string, unknown> } } = {
    error: { code, message: opts.message ?? ERROR_CATALOG[code].message },
  };
  if (Object.keys(details).length > 0) body.error.details = details;
  return Response.json(body, { status: ERROR_CATALOG[code].status, headers });
}

export function errorResponse(err: AppError): Response {
  return jsonError(err.code, { message: err.message, details: err.details });
}
