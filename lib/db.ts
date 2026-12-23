// Implements: FR-OPS-004
// PrismaClient singleton (server-only). Runtime dùng URL pooled; domain service nhận client qua tham số.
import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getConfig } from "@/lib/config";

export type Db = PrismaClient;

const globalForDb = globalThis as unknown as { tarotDb?: PrismaClient };

export function getDb(): PrismaClient {
  if (!globalForDb.tarotDb) {
    const adapter = new PrismaPg({ connectionString: getConfig().databaseUrl });
    globalForDb.tarotDb = new PrismaClient({ adapter });
  }
  return globalForDb.tarotDb;
}
