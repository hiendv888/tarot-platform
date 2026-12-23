// Implements: FR-OPS-003
// node-postgres ≥ 8.20 coi `sslmode=require` là `verify-full`; chứng chỉ Supabase ký bởi CA riêng của Supabase.
// Có DATABASE_CA_CERT → xác thực server bằng CA đó. Không có → giữ ngữ nghĩa libpq (mã hoá, không xác thực).
export type PgConnectionConfig = {
  connectionString: string;
  ssl: { ca: string; rejectUnauthorized: true } | undefined;
  /** true khi chứng chỉ server được xác thực bằng CA cấu hình. */
  verified: boolean;
  tls: boolean;
};

export function buildPgConfig(url: string, caCert: string | undefined): PgConnectionConfig {
  const parsed = new URL(url);
  const sslmode = parsed.searchParams.get("sslmode");
  // `pgbouncer`, `supa` là tham số của Prisma engine / Supabase, node-postgres không dùng.
  parsed.searchParams.delete("pgbouncer");
  parsed.searchParams.delete("supa");
  const tls = sslmode !== null && sslmode !== "disable";
  if (!tls) {
    const untouched = /[?&](pgbouncer|supa)=/.test(url) ? parsed.toString() : url;
    return { connectionString: untouched, ssl: undefined, verified: false, tls: false };
  }
  const ca = caCert?.includes("\\n") ? caCert.replace(/\\n/g, "\n") : caCert;
  if (ca && ca.includes("BEGIN CERTIFICATE")) {
    parsed.searchParams.delete("sslmode");
    parsed.searchParams.delete("uselibpqcompat");
    return { connectionString: parsed.toString(), ssl: { ca, rejectUnauthorized: true }, verified: true, tls: true };
  }
  parsed.searchParams.set("uselibpqcompat", "true");
  return { connectionString: parsed.toString(), ssl: undefined, verified: false, tls: true };
}
