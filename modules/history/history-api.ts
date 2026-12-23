// Implements: FR-HIST-001, FR-HIST-002, FR-HIST-003, FR-HIST-005, FR-HIST-006, FR-ANA-003
// Facade cho route handler: lấy PrismaClient qua getDb() để app/ không import lib/db (DESIGN §7, R9).
// `userId` truyền vào luôn là id lấy từ session (lib/http/session), không bao giờ từ request.
import { getDb } from "@/lib/db";
import type { FeedbackRatingDto } from "@/modules/reading/dto";
import { deleteReading, getMessages, getReading, getReadingPage, submitFeedback } from "./history-service";
import type { ListReadingsOptions } from "./reading-repository";

export const historyApi = {
  list: (userId: string, opts: ListReadingsOptions) => getReadingPage(getDb(), userId, opts),
  get: (id: string, userId: string) => getReading(getDb(), id, userId),
  remove: (id: string, userId: string) => deleteReading(getDb(), id, userId),
  messages: (id: string, userId: string) => getMessages(getDb(), id, userId),
  feedback: (id: string, userId: string, rating: FeedbackRatingDto) => submitFeedback(getDb(), id, userId, rating),
};
