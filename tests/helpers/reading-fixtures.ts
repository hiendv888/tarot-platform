// Implements: FR-READ-001, FR-READ-013
// Fixture dùng chung cho integration test luận giải/follow-up: user, reading đúng shape service tạo
// (snapshot thật từ catalog), cấu hình AI cho test. Không gọi LLM thật — test inject FakeProvider.
import type { Prisma, PrismaClient, ReadingStatus } from "@/generated/prisma/client";
import type { AiConfig } from "@/lib/config";
import { buildSnapshot } from "@/modules/reading/snapshot";
import { SPREAD_CONFIG, type SpreadType } from "@/modules/reading/spread-config";
import { getCatalog } from "@/modules/tarot";

export type EnabledAiConfig = Extract<AiConfig, { enabled: true }>;

/** modelFor giống aiConfig() với OPENAI_MODEL_READING=m-read, OPENAI_MODEL_FOLLOWUP=m-follow. */
export const testModelFor = (kind: "interpretation" | "follow_up") => (kind === "interpretation" ? "m-read" : "m-follow");

export function testAiConfig(overrides: Partial<EnabledAiConfig> = {}): EnabledAiConfig {
  return {
    enabled: true,
    provider: "fake",
    apiKey: undefined,
    modelFor: testModelFor,
    timeoutMs: 30_000,
    maxOutputTokens: 1200,
    maxInputTokens: 3000,
    maxRequestsPerUser: 30,
    ...overrides,
  };
}

export async function seedUser(db: PrismaClient): Promise<{ id: string }> {
  return db.user.create({ data: {}, select: { id: true } });
}

export type SeedReadingOptions = {
  question?: string;
  topic?: string;
  spread?: SpreadType;
  status?: ReadingStatus;
  failureCount?: number;
  interpretStartedAt?: Date;
  interpretation?: Record<string, unknown>;
  createdAt?: Date;
  /** Ghi đè snapshot của lá đầu tiên (giả lập deck content hỏng). */
  brokenSnapshot?: Record<string, unknown>;
};

let seq = 0;

/** Reading với lá thật từ catalog (lá khác nhau giữa các reading), snapshot giống reading-service tạo. */
export async function seedReading(db: PrismaClient, userId: string, opts: SeedReadingOptions = {}) {
  const spread = opts.spread ?? "three_cards";
  const catalog = getCatalog();
  const offset = (seq++ * 3) % (catalog.cards.length - 3);
  const cards = SPREAD_CONFIG[spread].positions.map((p, i) => {
    const card = catalog.cards[offset + i];
    const drawn = {
      cardId: card.id,
      position: p.key,
      orientation: (i % 2 === 0 ? "upright" : "reversed") as "upright" | "reversed",
      displayOrder: i,
    };
    const snapshot = (i === 0 && opts.brokenSnapshot ? opts.brokenSnapshot : buildSnapshot(card, drawn, spread)) as Prisma.InputJsonValue;
    return { ...drawn, snapshot };
  });
  return db.reading.create({
    data: {
      userId,
      question: opts.question ?? `Công việc sắp tới của tôi sẽ thế nào? (${seq})`,
      topic: opts.topic ?? "career",
      spreadType: spread,
      spreadVersion: 1,
      contentVersion: catalog.contentVersion,
      status: opts.status ?? "PENDING",
      failureCount: opts.failureCount ?? 0,
      interpretStartedAt: opts.interpretStartedAt ?? null,
      interpretation: opts.interpretation as never,
      ...(opts.createdAt ? { createdAt: opts.createdAt } : {}),
      cards: { create: cards },
    },
    include: { cards: { orderBy: { displayOrder: "asc" } } },
  });
}

/** Các dòng reading_cards theo display_order — dùng để so byte-identical trước/sau (FR-DRAW-009). */
export async function cardRows(db: PrismaClient, readingId: string): Promise<string> {
  const rows = await db.readingCard.findMany({ where: { readingId }, orderBy: { displayOrder: "asc" } });
  return JSON.stringify(rows);
}

export const noSleep = async (ms: number): Promise<void> => void ms;
