// Implements: FR-OPS-004, FR-ANA-003 — harness DB cho integration test (PostgreSQL thật, không mock).
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://tarot:tarot@localhost:54329/tarot_test";

let client: PrismaClient | undefined;

export function testDb(): PrismaClient {
  client ??= new PrismaClient({ adapter: new PrismaPg({ connectionString: TEST_DATABASE_URL }) });
  return client;
}

const TABLES = [
  "reading_feedback",
  "ai_requests",
  "conversation_messages",
  "reading_cards",
  "readings",
  "user_sessions",
  "users",
  "rate_limit_hits",
];

/** Xoá dữ liệu giữa các test, giữ `tarot_cards` (deck seed). */
export async function resetDb(db: PrismaClient = testDb()): Promise<void> {
  await db.$executeRawUnsafe(`TRUNCATE ${TABLES.join(", ")} RESTART IDENTITY CASCADE`);
}

export async function closeDb(): Promise<void> {
  await client?.$disconnect();
  client = undefined;
}
