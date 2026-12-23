// Implements: FR-HIST-001, FR-HIST-002, FR-HIST-003, FR-HIST-005, FR-HIST-006
// Use case lịch sử: gọi repository (luôn kèm userId từ session) và map sang DTO. Không tìm thấy và
// "của người khác" đều thành cùng một AppError("NOT_FOUND") — body 404 giống hệt nhau (FR-HIST-002).
// Không gọi LLM ở bất kỳ đường nào (FR-HIST-003, R6).
import type { PrismaClient } from "@/generated/prisma/client";
import { AppError } from "@/lib/http/errors";
import { log } from "@/lib/log";
import { toMessageDto, toReadingDto, toReadingListItemDto, type MessageDto, type ReadingDto, type ReadingListItemDto } from "@/modules/reading/dto";
import { deleteOwnedReading, findOwnedReading, listMessages, listReadings, type ListReadingsOptions } from "./reading-repository";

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
