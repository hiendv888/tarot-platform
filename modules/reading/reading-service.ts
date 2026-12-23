// Implements: FR-DRAW-003, FR-DRAW-004, FR-DRAW-006, FR-DRAW-007, FR-DRAW-009, FR-DECK-008, FR-READ-020
// Tạo reading. Thứ tự cố định (DESIGN §4, R1/R4/R7): safety → rate limit → deck đủ 78 lá → rút bằng
// CSPRNG → persist reading + reading_cards (kèm snapshot) trong MỘT transaction → trả DTO. Không gọi LLM.
// Đây là nơi duy nhất insert `reading_cards`; module không có hàm nào cập nhật lá đã rút (FR-DRAW-009).
import type { PrismaClient } from "@/generated/prisma/client";
import { AppError } from "@/lib/http/errors";
import { log } from "@/lib/log";
import { classifyReadingInput } from "@/modules/ai/safety";
import { SUPPORT_RESOURCES } from "@/modules/ai/support-resources";
import { limitRule } from "@/modules/security/limits";
import { enforce } from "@/modules/security/rate-limiter";
import { DeckUnavailableError, getCompleteCatalog, type Catalog } from "@/modules/tarot";
import { toDbDate } from "./calendar";
import { drawCards } from "./draw-engine";
import { toReadingDto, type ReadingDto } from "./dto";
import { cryptoRandomSource } from "./random";
import type { Topic } from "./schemas";
import { buildSnapshot } from "./snapshot";
import { SPREAD_CONFIG_VERSION, type SpreadType } from "./spread-config";

export type CreateReadingInput = {
  /** Luôn là id lấy từ session ở server (R9). */
  userId: string;
  ip: string;
  /** Đã trim và kiểm độ dài ở schema request. */
  question: string;
  /** Bối cảnh tuỳ chọn, đã trim/kiểm độ dài ở schema request; rỗng là `null` (FR-READ-020). Không log. */
  context?: string | null;
  topic: Topic;
  spreadType: SpreadType;
  isDaily?: boolean;
  /** Ngày `YYYY-MM-DD` theo giờ Việt Nam, chỉ cho daily reading (unique theo user). */
  dailyDate?: string;
  /** Đồng hồ cho rate limiter; mặc định thời điểm hiện tại. */
  now?: Date;
};

function loadCompleteCatalog(): Catalog {
  try {
    return getCompleteCatalog();
  } catch (err) {
    if (err instanceof DeckUnavailableError) {
      log.error("deck.unavailable", { count: err.problems.length });
      throw new AppError("DECK_UNAVAILABLE");
    }
    throw err;
  }
}

/**
 * R4: câu hỏi hoặc bối cảnh khủng hoảng → 422 `CRISIS_DETECTED` kèm kênh hỗ trợ (FR-READ-020: hai phần được
 * phân loại riêng). Thuần, không chạm DB — route gọi nó TRƯỚC `ensureSessionUser` để limiter tạo session
 * (30/giờ/IP) không che kênh hỗ trợ bằng 429, và `createReading` gọi lại để mọi đường tạo reading đều qua safety.
 * Log chỉ có route — không nội dung, không cho biết phần nào khớp (R5).
 */
export function assertNotCrisis(question: string, context?: string | null): void {
  if (classifyReadingInput(question, context).label === "crisis") {
    log.warn("reading.crisis_blocked", { route: "readings.create" });
    throw new AppError("CRISIS_DETECTED", { resources: SUPPORT_RESOURCES });
  }
}

export async function createReading(db: PrismaClient, args: CreateReadingInput): Promise<ReadingDto> {
  const { userId, ip, question, topic, spreadType, isDaily = false, dailyDate, now } = args;
  const context = args.context ? args.context : null;

  // R4: câu hỏi/bối cảnh khủng hoảng dừng trước khi rút bài, trước limiter, không tạo dòng nào.
  assertNotCrisis(question, context);

  await enforce(db, { ...limitRule("reading_create_user", userId), now });
  await enforce(db, { ...limitRule("reading_create_ip", ip), now });

  const catalog = loadCompleteCatalog();
  const drawn = drawCards(
    catalog.cards.map((c) => c.id),
    spreadType,
    cryptoRandomSource,
  );
  const cards = drawn.map((d) => {
    const card = catalog.byId.get(d.cardId);
    if (!card) throw new AppError("DECK_UNAVAILABLE");
    return {
      cardId: d.cardId,
      position: d.position,
      orientation: d.orientation,
      displayOrder: d.displayOrder,
      snapshot: buildSnapshot(card, d, spreadType, topic),
    };
  });

  const reading = await db.$transaction((tx) =>
    tx.reading.create({
      data: {
        userId,
        question,
        context,
        topic,
        spreadType,
        spreadVersion: SPREAD_CONFIG_VERSION,
        contentVersion: catalog.contentVersion,
        status: "PENDING",
        isDaily,
        dailyDate: dailyDate === undefined ? null : toDbDate(dailyDate),
        cards: { create: cards },
      },
      include: { cards: { orderBy: { displayOrder: "asc" } } },
    }),
  );

  log.info("reading.created", { readingId: reading.id, userId, status: reading.status });
  return toReadingDto(reading);
}
