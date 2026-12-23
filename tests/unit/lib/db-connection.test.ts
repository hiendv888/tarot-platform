// Implements: FR-OPS-003, R10 — cấu hình TLS kết nối Postgres (Supabase pooler) cho node-postgres.
import { describe, expect, it } from "vitest";
import { buildPgConfig } from "@/lib/db-connection";

const SUPABASE = "postgresql://u:p@aws-1-ap-southeast-1.pooler.supabase.com:6543/postgres?sslmode=require&supa=base-pooler.x&pgbouncer=true";
const CA = "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----";

describe("buildPgConfig", () => {
  it("verifies the server certificate against the configured CA and drops sslmode from the URL", () => {
    const cfg = buildPgConfig(SUPABASE, CA);
    expect(cfg.ssl).toEqual({ ca: CA, rejectUnauthorized: true });
    expect(cfg.connectionString).not.toContain("sslmode");
    expect(cfg.connectionString).not.toContain("pgbouncer");
    expect(cfg.connectionString).not.toContain("supa=");
    expect(cfg.verified).toBe(true);
  });

  it("produces a pg config where the explicit CA survives connection-string parsing", async () => {
    const { parse } = await import("pg-connection-string");
    const cfg = buildPgConfig(SUPABASE, CA);
    // node-postgres merge parse(connectionString) SAU config — sslmode còn trong URL sẽ ghi đè ssl.
    const merged = { ssl: cfg.ssl, ...parse(cfg.connectionString) };
    expect(merged.ssl).toEqual({ ca: CA, rejectUnauthorized: true });
  });

  it("keeps libpq semantics (encrypted, unverified) when no CA is configured", () => {
    const cfg = buildPgConfig(SUPABASE, undefined);
    expect(cfg.ssl).toBeUndefined();
    expect(cfg.connectionString).toContain("sslmode=require");
    expect(cfg.connectionString).toContain("uselibpqcompat=true");
    expect(cfg.connectionString).not.toContain("pgbouncer");
    expect(cfg.verified).toBe(false);
  });

  it("leaves a local URL without sslmode untouched", () => {
    const local = "postgresql://tarot:tarot@localhost:54329/tarot";
    expect(buildPgConfig(local, undefined)).toEqual({ connectionString: local, verified: false, ssl: undefined, tls: false });
  });

  it("accepts a CA given with escaped newlines (single-line env var)", () => {
    const cfg = buildPgConfig(SUPABASE, CA.replace(/\n/g, "\\n"));
    expect((cfg.ssl as { ca: string }).ca).toBe(CA);
  });
});
