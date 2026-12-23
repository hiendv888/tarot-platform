// Implements: FR-DECK-007 — `npm run db:seed`: nạp deck vào DB của môi trường hiện tại (kết nối trực tiếp).
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { getCatalog } from "../modules/tarot";
import { seedDeck } from "../modules/tarot/seed";
import { buildPgConfig } from "../lib/db-connection";

const url =
  process.env.DIRECT_URL ?? process.env.POSTGRES_URL_NON_POOLING ?? process.env.DATABASE_URL ?? process.env.POSTGRES_PRISMA_URL;
if (!url) {
  console.error("seed: thiếu DIRECT_URL/POSTGRES_URL_NON_POOLING/DATABASE_URL");
  process.exit(1);
}

const conn = buildPgConfig(url, process.env.DATABASE_CA_CERT);
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: conn.connectionString, ssl: conn.ssl }) });
seedDeck(db, getCatalog())
  .then((n) => console.log(`seed: ${n} lá, content_version ${getCatalog().contentVersion}`))
  .catch((err: unknown) => {
    console.error(`seed: thất bại (${err instanceof Error ? err.name : "unknown"})`);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
