// Implements: FR-DRAW-004, FR-DRAW-007, FR-DRAW-008
// Facade cho route handler: lấy PrismaClient qua getDb() để app/ không import lib/db (DESIGN §7, R9).
// `userId` truyền vào luôn là id lấy từ session (lib/http/session), không bao giờ từ request.
import { getDb } from "@/lib/db";
import { createDailyReading, type CreateDailyReadingInput } from "./daily";
import { assertNotCrisis, createReading, type CreateReadingInput } from "./reading-service";

export const readingApi = {
  /** Safety thuần (R4), không cần session — route gọi trước khi tạo session/user. */
  assertNotCrisis,
  create: (args: CreateReadingInput) => createReading(getDb(), args),
  createDaily: (args: CreateDailyReadingInput) => createDailyReading(getDb(), args),
};
