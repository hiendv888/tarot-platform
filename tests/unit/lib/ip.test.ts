// Implements: FR-SEC-001, FR-READ-016
// Khoá limiter theo IP: IPv4 giữ nguyên từng địa chỉ; IPv6 gom theo /64 (một khách hàng thường được cấp cả
// một /64, đổi 64 bit cuối là có địa chỉ mới — không gom thì limiter ai_ip bị vượt dễ dàng).
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ipKey } from "@/lib/http/ip";

const sha16 = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

describe("ipKey", () => {
  it("IPv4 is unchanged: the key is the hash of the address itself, one key per address", () => {
    expect(ipKey("203.0.113.7")).toBe(sha16("203.0.113.7"));
    expect(ipKey("203.0.113.7")).not.toBe(ipKey("203.0.113.8"));
  });

  it("two IPv6 addresses in the same /64 share one key", () => {
    expect(ipKey("2001:db8:abcd:12::1")).toBe(ipKey("2001:db8:abcd:12:ffff:eeee:dddd:cccc"));
    expect(ipKey("2001:db8:abcd:12:1:2:3:4")).toBe(ipKey("2001:db8:abcd:12:9:8:7:6"));
  });

  it("compressed, zero-padded and upper-case spellings of the same /64 share one key", () => {
    const k = ipKey("2001:db8:0:12::1");
    expect(ipKey("2001:0DB8:0000:0012:0000:0000:0000:0001")).toBe(k);
    expect(ipKey("2001:db8::12:aaaa:bbbb:cccc:dddd")).toBe(k);
    expect(ipKey("[2001:db8:0:12::5]")).toBe(k);
    expect(ipKey("2001:db8:0:12::5%eth0")).toBe(k);
  });

  it("different /64 prefixes get different keys", () => {
    expect(ipKey("2001:db8:abcd:12::1")).not.toBe(ipKey("2001:db8:abcd:13::1"));
    expect(ipKey("2001:db8::1")).not.toBe(ipKey("2001:db9::1"));
    expect(ipKey("::1")).not.toBe(ipKey("2001:db8::1"));
  });

  it("IPv4-mapped IPv6 (::ffff:a.b.c.d) is treated as the IPv4 address", () => {
    expect(ipKey("::ffff:1.2.3.4")).toBe(ipKey("1.2.3.4"));
    expect(ipKey("::FFFF:1.2.3.4")).toBe(ipKey("1.2.3.4"));
    expect(ipKey("::ffff:0102:0304")).toBe(ipKey("1.2.3.4"));
    expect(ipKey("::ffff:1.2.3.4")).not.toBe(ipKey("::ffff:1.2.3.5"));
  });

  it("an unparseable value still yields a stable key (hash of the raw string)", () => {
    expect(ipKey("not-an-ip")).toBe(sha16("not-an-ip"));
    expect(ipKey("1:2:3")).toBe(sha16("1:2:3"));
  });
});
