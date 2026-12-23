// Implements: FR-READ-001, FR-READ-013
// Fixture dùng chung cho integration test luận giải/follow-up: user, reading đúng shape service tạo
// (snapshot thật từ catalog), cấu hình AI cho test. Không gọi LLM thật — test inject FakeProvider.
import type { Prisma, PrismaClient, ReadingStatus } from "@/generated/prisma/client";
import type { AiConfig } from "@/lib/config";
import type { Topic } from "@/modules/reading/schemas";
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
    // Luận giải lần đầu (FR-READ-021). Fixture giữ 3 attempt để test cơ chế retry; cấu hình mặc định (55 s) cho 2.
    readingTimeoutMs: 30_000,
    readingMaxOutputTokens: 2500,
    readingMaxAttempts: 3,
    // Mặc định production (A4): prompt interpretation-v3 + grounding core/imagery/chủ đề thật vượt 3000.
    maxInputTokens: 4500,
    maxRequestsPerUser: 30,
    maxRequestsPerDay: 2000,
    ...overrides,
  };
}

export async function seedUser(db: PrismaClient): Promise<{ id: string }> {
  return db.user.create({ data: {}, select: { id: true } });
}

export type SeedReadingOptions = {
  question?: string;
  /** Bối cảnh tuỳ chọn của reading (FR-READ-020); mặc định null. */
  context?: string | null;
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
  const positions = SPREAD_CONFIG[spread].positions;
  // Spread ≤ 3 lá giữ đúng dãy offset cũ; spread dài (tới 10 lá) không vượt cuối catalog.
  const offset = (seq++ * 3) % (catalog.cards.length - Math.max(positions.length, 3));
  const cards = positions.map((p, i) => {
    const card = catalog.cards[offset + i];
    const drawn = {
      cardId: card.id,
      position: p.key,
      orientation: (i % 2 === 0 ? "upright" : "reversed") as "upright" | "reversed",
      displayOrder: i,
    };
    const snapshot = (i === 0 && opts.brokenSnapshot ? opts.brokenSnapshot : buildSnapshot(card, drawn, spread, (opts.topic ?? "career") as Topic)) as Prisma.InputJsonValue;
    return { ...drawn, snapshot };
  });
  return db.reading.create({
    data: {
      userId,
      question: opts.question ?? `Công việc sắp tới của tôi sẽ thế nào? (${seq})`,
      context: opts.context ?? null,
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

/** `n` dòng ai_requests SUCCEEDED đã kết thúc, created_at = now() của DB (hôm nay); `userId` null = user đã xoá. */
export async function seedAiRequests(db: PrismaClient, userId: string | null, n: number): Promise<void> {
  await db.aiRequest.createMany({
    data: Array.from({ length: n }, () => ({
      userId,
      requestType: "follow_up" as const,
      attempt: 1,
      promptVersion: "follow-up-v1",
      model: "m-follow",
      latencyMs: 10,
      status: "SUCCEEDED" as const,
    })),
  });
}

/** Chờ tới khi `cond` đúng (vd. FakeProvider đang trong lời gọi) — poll 5 ms, quá hạn thì ném lỗi. */
export async function waitFor(cond: () => boolean | Promise<boolean>, timeoutMs = 5_000): Promise<void> {
  const started = Date.now();
  while (!(await cond())) {
    if (Date.now() - started > timeoutMs) throw new Error("waitFor: condition not met in time");
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  }
}

/** Các dòng log JSON đã ghi qua một spy console.* (logger một dòng JSON). */
export function loggedEntries(spy: { mock: { calls: unknown[][] } }): Record<string, unknown>[] {
  return spy.mock.calls
    .map((args) => args[0])
    .filter((line): line is string => typeof line === "string" && line.startsWith("{"))
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}
