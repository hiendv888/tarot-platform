// Implements: FR-ADM-001
import { describe, expect, it } from "vitest";
import { ADMIN_WWW_AUTHENTICATE, adminCredentialsFromEnv, checkBasicAuth } from "@/modules/security/admin-auth";

const creds = { username: "ops-admin", password: "pw:with:colons-123" };
const basic = (user: string, pass: string) => `Basic ${Buffer.from(`${user}:${pass}`, "utf8").toString("base64")}`;

describe("admin auth (FR-ADM-001)", () => {
  it("is ok when user and password match", () => {
    expect(checkBasicAuth(basic(creds.username, creds.password), creds)).toBe("ok");
  });

  it("accepts the scheme case-insensitively", () => {
    const header = basic(creds.username, creds.password).replace("Basic", "basic");
    expect(checkBasicAuth(header, creds)).toBe("ok");
  });

  it("splits on the first colon only (password may contain ':')", () => {
    expect(checkBasicAuth(basic("ops-admin", "pw:with:colons-123"), creds)).toBe("ok");
    // Chỉ phần trước dấu ':' đầu tiên là username: "ops-admin:pw" + ":" + "with..." decode giống hệt credential đúng.
    expect(checkBasicAuth(basic("ops-admin", "pw"), creds)).toBe("denied");
    expect(checkBasicAuth(basic("ops", "admin:pw:with:colons-123"), creds)).toBe("denied");
  });

  it("is denied for a wrong password or a wrong user", () => {
    expect(checkBasicAuth(basic(creds.username, "wrong"), creds)).toBe("denied");
    expect(checkBasicAuth(basic("someone", creds.password), creds)).toBe("denied");
    expect(checkBasicAuth(basic(creds.username, `${creds.password}x`), creds)).toBe("denied");
  });

  it("is denied without a header", () => {
    expect(checkBasicAuth(null, creds)).toBe("denied");
    expect(checkBasicAuth("", creds)).toBe("denied");
  });

  it("is denied for malformed headers", () => {
    expect(checkBasicAuth("Bearer abc.def", creds)).toBe("denied");
    expect(checkBasicAuth("Basic", creds)).toBe("denied");
    expect(checkBasicAuth("Basic !!!not-base64!!!", creds)).toBe("denied");
    expect(checkBasicAuth(`Basic ${Buffer.from("no-colon-here").toString("base64")}`, creds)).toBe("denied");
    expect(checkBasicAuth(`Basic ${"A".repeat(5000)}`, creds)).toBe("denied");
  });

  it("is disabled when username or password is not configured, even with a header", () => {
    const header = basic(creds.username, creds.password);
    expect(checkBasicAuth(header, {})).toBe("disabled");
    expect(checkBasicAuth(header, { username: creds.username })).toBe("disabled");
    expect(checkBasicAuth(header, { password: creds.password })).toBe("disabled");
    expect(checkBasicAuth(header, { username: "  ", password: creds.password })).toBe("disabled");
    expect(checkBasicAuth(null, { username: "", password: "" })).toBe("disabled");
  });

  it("reads credentials from env, trimming and treating blanks as missing", () => {
    expect(adminCredentialsFromEnv({ ADMIN_USERNAME: " ops ", ADMIN_PASSWORD: "secret-value " })).toEqual({
      username: "ops",
      password: "secret-value",
    });
    expect(adminCredentialsFromEnv({ ADMIN_USERNAME: "", ADMIN_PASSWORD: "   " })).toEqual({
      username: undefined,
      password: undefined,
    });
  });

  it("advertises a Basic realm with UTF-8 charset", () => {
    expect(ADMIN_WWW_AUTHENTICATE).toBe('Basic realm="tarot-admin", charset="UTF-8"');
  });
});
