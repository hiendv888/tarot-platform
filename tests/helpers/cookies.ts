// Implements: FR-USER-001, FR-USER-005
// Cookie store giả lập `await cookies()` của Next trong route handler, dựng trên chính lớp
// RequestCookies/ResponseCookies mà Next dùng, nên chuỗi Set-Cookie đúng như runtime thật.
// Dùng: vi.mock("next/headers", async () => (await import("@/tests/helpers/cookies")).nextHeadersMock)
import { RequestCookies, ResponseCookies } from "next/dist/compiled/@edge-runtime/cookies";

export type TestCookieJar = ReturnType<typeof createCookieJar>;

export function createCookieJar(cookieHeader?: string) {
  const request = new RequestCookies(new Headers(cookieHeader ? { cookie: cookieHeader } : undefined));
  const responseHeaders = new Headers();
  const response = new ResponseCookies(responseHeaders);
  return {
    get: (name: string) => request.get(name),
    has: (name: string) => request.has(name),
    getAll: () => request.getAll(),
    set: (...args: Parameters<ResponseCookies["set"]>) => {
      response.set(...args);
    },
    delete: (...args: Parameters<ResponseCookies["delete"]>) => {
      response.delete(...args);
    },
    /** Các header Set-Cookie mà route đã yêu cầu ghi. */
    setCookieHeaders: () => responseHeaders.getSetCookie(),
  };
}

let current: TestCookieJar = createCookieJar();

export function installCookieJar(jar: TestCookieJar): TestCookieJar {
  current = jar;
  return jar;
}

export const nextHeadersMock = {
  cookies: async () => current,
};

export type ParsedSetCookie = { name: string; value: string; attributes: Record<string, string | true> };

/** Tách `name=value; Attr=x; Flag` thành object; tên attribute chuẩn hoá về chữ thường. */
export function parseSetCookie(header: string): ParsedSetCookie {
  const [pair, ...attrs] = header.split(";").map((p) => p.trim());
  const eq = pair.indexOf("=");
  const attributes: Record<string, string | true> = {};
  for (const attr of attrs) {
    const i = attr.indexOf("=");
    if (i === -1) attributes[attr.toLowerCase()] = true;
    else attributes[attr.slice(0, i).toLowerCase()] = attr.slice(i + 1);
  }
  return { name: pair.slice(0, eq), value: decodeURIComponent(pair.slice(eq + 1)), attributes };
}
