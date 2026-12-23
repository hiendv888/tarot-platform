// Implements: FR-DRAW-008
// Lá bài trong ngày: một reading one_card / general / câu hỏi cố định cho mỗi user mỗi ngày giờ Việt Nam.
// Gọi lại trong ngày trả đúng reading đã rút (R1 — không rút lại). Đọc trước chỉ là đường nhanh; người
// quyết định khi hai request đua nhau là unique (user_id, daily_date): bên thua nhận P2002 và trả
// reading của bên thắng.
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { log } from "@/lib/log";
import { findOwnedDailyReading } from "@/modules/history/reading-repository";
import { vnDate } from "./calendar";
import { toReadingDto, type ReadingDto } from "./dto";
import { createReading } from "./reading-service";

export { vnDate } from "./calendar";

export const DAILY_QUESTION = "Thông điệp cho hôm nay của tôi là gì?";

export type CreateDailyReadingInput = {
  /** Luôn là id lấy từ session ở server (R9). */
  userId: string;
  ip: string;
  /** Đồng hồ inject được cho test; mặc định thời điểm hiện tại. */
  now?: Date;
};

export type DailyReadingResult = { reading: ReadingDto; created: boolean };

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

export async function createDailyReading(db: PrismaClient, args: CreateDailyReadingInput): Promise<DailyReadingResult> {
  const { userId, ip } = args;
  const now = args.now ?? new Date();
  const dailyDate = vnDate(now);

  const existing = await findOwnedDailyReading(db, userId, dailyDate);
  if (existing) return { reading: toReadingDto(existing), created: false };

  try {
    const reading = await createReading(db, {
      userId,
      ip,
      question: DAILY_QUESTION,
      topic: "general",
      spreadType: "one_card",
      isDaily: true,
      dailyDate,
      now,
    });
    return { reading, created: true };
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    const winner = await findOwnedDailyReading(db, userId, dailyDate);
    if (!winner) throw err;
    log.info("reading.daily_conflict", { readingId: winner.id, userId });
    return { reading: toReadingDto(winner), created: false };
  }
}
