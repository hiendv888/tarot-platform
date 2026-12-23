// Implements: FR-USER-001, FR-USER-002
// Gọi trực tiếp route handler đã export (withApi) với Request thật và cookie store giả lập.
import { createCookieJar, parseSetCookie, installCookieJar, type ParsedSetCookie } from "./cookies";

export const TEST_ORIGIN = "https://tarot.example";
export const SESSION_COOKIE_NAME = "tarot_sid";

type RouteHandler<P> = (req: Request, ctx: { params: Promise<P> }) => Promise<Response>;

export type CallOptions<P = Record<string, never>> = {
  method: string;
  path: string;
  /** Token đặt vào cookie `tarot_sid` của request. */
  sid?: string;
  body?: unknown;
  ip?: string;
  headers?: Record<string, string>;
  params?: P;
};

export type CallResult = {
  res: Response;
  status: number;
  json: () => Promise<unknown>;
  text: string;
  setCookies: ParsedSetCookie[];
  /** Cookie `tarot_sid` mà response yêu cầu ghi (nếu có). */
  sessionCookie: ParsedSetCookie | undefined;
};

export async function callRoute<P = Record<string, never>>(handler: RouteHandler<P>, opts: CallOptions<P>): Promise<CallResult> {
  const jar = installCookieJar(createCookieJar(opts.sid !== undefined ? `${SESSION_COOKIE_NAME}=${opts.sid}` : undefined));
  const headers: Record<string, string> = {
    origin: TEST_ORIGIN,
    "x-forwarded-for": opts.ip ?? "198.51.100.10",
    ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
    ...opts.headers,
  };
  const req = new Request(`${TEST_ORIGIN}${opts.path}`, {
    method: opts.method,
    headers,
    body: opts.body === undefined ? undefined : typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body),
  });
  const res = await handler(req, { params: Promise.resolve(opts.params ?? ({} as P)) });
  const text = await res.text();
  const setCookies = jar.setCookieHeaders().map(parseSetCookie);
  return {
    res,
    status: res.status,
    text,
    json: async () => JSON.parse(text),
    setCookies,
    sessionCookie: setCookies.find((c) => c.name === SESSION_COOKIE_NAME),
  };
}
