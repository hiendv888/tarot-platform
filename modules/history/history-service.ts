// Implements: FR-HIST-001, FR-HIST-002, FR-HIST-003, FR-HIST-005, FR-HIST-006, FR-ANA-003
// Use case lịch sử: gọi repository (luôn kèm userId từ session) và map sang DTO. Không tìm thấy và
// "của người khác" đều thành cùng một AppError("NOT_FOUND") — body 404 giống hệt nhau (FR-HIST-002).
// Không gọi LLM ở bất kỳ đường nào (FR-HIST-003, R6). Đánh giá luận giải (FR-ANA-003) chỉ ghi điểm, không log.
import type { PrismaClient } from "@/generated/prisma/client";
import { AppError } from "@/lib/http/errors";
import { log } from "@/lib/log";
import {
  FEEDBACK_RATING_VALUE,
  toMessageDto,
  toReadingDto,
  toReadingListItemDto,
  type FeedbackRatingDto,
  type MessageDto,
  type ReadingDto,
  type ReadingListItemDto,
} from "@/modules/reading/dto";
import { limitRule } from "@/modules/security/limits";
import { enforce } from "@/modules/security/rate-limiter";
import {
  deleteOwnedReading,
  findOwnedReading,
  listMessages,
  listReadings,
  saveOwnedFeedback,
  type ListReadingsOptions,
} from "./reading-repository";

export type ReadingListPage = { readings: ReadingListItemDto[]; next_cursor: string | null };

export async function getReadingPage(db: PrismaClient, userId: string, opts: ListReadingsOptions): Promise<ReadingListPage> {
  const page = await listReadings(db, userId, opts);
  return { readings: page.items.map(toReadingListItemDto), next_cursor: page.nextCursor };
}

export async function getReading(db: PrismaClient, id: string, userId: string): Promise<ReadingDto> {
  const reading = await findOwnedReading(db, id, userId);
  if (!reading) throw new AppError("NOT_FOUND");
  return toReadingDto(reading);
}

export async function deleteReading(db: PrismaClient, id: string, userId: string): Promise<void> {
  if (!(await deleteOwnedReading(db, id, userId))) throw new AppError("NOT_FOUND");
  log.info("reading.deleted", { readingId: id, userId });
}

export async function getMessages(db: PrismaClient, id: string, userId: string): Promise<{ messages: MessageDto[] }> {
  const rows = await listMessages(db, id, userId);
  if (!rows) throw new AppError("NOT_FOUND");
  return { messages: rows.map(toMessageDto) };
}

/**
 * Đánh giá 👍/👎 của owner cho reading đã COMPLETED (FR-ANA-003). Rate limit `feedback_user` theo userId từ session
 * trước khi chạm reading; 404 đồng nhất cho "không tồn tại"/"của người khác"; 409 khi chưa có luận giải. Gửi lại cùng
 * hay khác lựa chọn đều trả kết quả hiện tại, DB chỉ có một dòng.
 */
export async function submitFeedback(
  db: PrismaClient,
  id: string,
  userId: string,
  rating: FeedbackRatingDto,
  now: Date = new Date(),
): Promise<{ rating: FeedbackRatingDto }> {
  await enforce(db, { ...limitRule("feedback_user", userId), now });
  const result = await saveOwnedFeedback(db, id, userId, FEEDBACK_RATING_VALUE[rating]);
  if (result === "not_found") throw new AppError("NOT_FOUND");
  if (result === "not_completed") throw new AppError("READING_NOT_COMPLETED");
  return { rating };
}
