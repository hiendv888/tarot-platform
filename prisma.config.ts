// Implements: FR-OPS-003, FR-OPS-004
// Migration dùng kết nối trực tiếp (không qua pgBouncer transaction mode).
import { defineConfig } from "prisma/config";

const migrationUrl =
  process.env.DIRECT_URL ?? process.env.POSTGRES_URL_NON_POOLING ?? process.env.DATABASE_URL ?? process.env.POSTGRES_PRISMA_URL;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "tsx prisma/seed.ts" },
  ...(migrationUrl ? { datasource: { url: migrationUrl } } : {}),
});
