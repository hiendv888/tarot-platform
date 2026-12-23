// Implements: FR-OPS-005, NFR-OPS-004 — Vercel Cron gọi /api/health mỗi ngày để DB Supabase Free không bị tự pause
// (pause sau ~7 ngày không truy cập). Health chạy `SELECT 1` vào DB.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Cron = { path: string; schedule: string };
const vercel = JSON.parse(readFileSync("vercel.json", "utf8")) as { crons?: Cron[]; regions?: string[] };

describe("uptime cron", () => {
  it("calls /api/health exactly once per day", () => {
    const crons = (vercel.crons ?? []).filter((c) => c.path === "/api/health");
    expect(crons).toHaveLength(1);
    const fields = crons[0].schedule.trim().split(/\s+/);
    expect(fields).toHaveLength(5);
    const [minute, hour, dom, month, dow] = fields;
    expect(minute).toMatch(/^\d{1,2}$/);
    expect(hour).toMatch(/^\d{1,2}$/);
    expect([dom, month, dow]).toEqual(["*", "*", "*"]);
  });

  it("keeps the existing deployment settings", () => {
    expect(vercel.regions).toEqual(["sin1"]);
  });
});
