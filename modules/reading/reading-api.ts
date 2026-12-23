// Implements: FR-DRAW-004, FR-DRAW-008
// Facade cho route handler: lấy PrismaClient qua getDb() để app/ không import lib/db (DESIGN §7, R9).
// `userId` truyền vào luôn là id lấy từ session (lib/http/session), không bao giờ từ request.
import { getDb } from "@/lib/db";
import { createDailyReading, type CreateDailyReadingInput } from "./daily";
import { createReading, type CreateReadingInput } from "./reading-service";

export const readingApi = {
  create: (args: CreateReadingInput) => createReading(getDb(), args),
  createDaily: (args: CreateDailyReadingInput) => createDailyReading(getDb(), args),
};
