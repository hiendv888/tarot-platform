// Implements: FR-OPS-004, FR-OPS-003
// PrismaClient singleton (server-only). Runtime dùng URL pooled; domain service nhận client qua tham số.
import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getConfig } from "@/lib/config";
import { buildPgConfig } from "@/lib/db-connection";
import { log } from "@/lib/log";

export type Db = PrismaClient;

const globalForDb = globalThis as unknown as { tarotDb?: PrismaClient };

export function getDb(): PrismaClient {
  if (!globalForDb.tarotDb) {
    const cfg = getConfig();
    const conn = buildPgConfig(cfg.databaseUrl, cfg.databaseCaCert);
    if (conn.tls && !conn.verified) log.warn("db.tls_unverified", { result: "set DATABASE_CA_CERT" });
    const adapter = new PrismaPg({ connectionString: conn.connectionString, ssl: conn.ssl });
    globalForDb.tarotDb = new PrismaClient({ adapter });
  }
  return globalForDb.tarotDb;
}
