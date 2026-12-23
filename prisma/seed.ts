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
  .then((r) => console.log(`seed: ${r.cards} lá, content_version ${getCatalog().contentVersion}${r.skipped ? " (đã đúng version — bỏ qua)" : ""}`))
  .catch((err: unknown) => {
    // Chỉ in tên lỗi + mã Prisma (P2xxx) + meta.code của driver — không in connection string hay dữ liệu.
    const e = err as { name?: string; code?: string; meta?: { code?: string; driverAdapterError?: { cause?: { kind?: string; code?: string } } } };
    const cause = e.meta?.driverAdapterError?.cause;
    console.error(`seed: thất bại (${e.name ?? "unknown"} ${e.code ?? ""} ${e.meta?.code ?? ""} ${cause?.kind ?? ""} ${cause?.code ?? ""})`.replace(/\s+\)/, ")"));
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
