// Implements: FR-HIST-001, FR-HIST-002, FR-HIST-003, FR-HIST-005, FR-HIST-006, FR-DRAW-008, FR-ANA-003
// Repository duy nhất cho reading/message của user (DESIGN §7, R9). Mọi hàm export đều BẮT BUỘC
// `userId` lấy từ session và lọc theo nó ngay trong câu truy vấn: reading của người khác và id không
// tồn tại cho cùng một kết quả (null/false) để tầng trên trả 404 đồng nhất. Id không phải UUID → coi
// như không tồn tại (không để Postgres ném lỗi cast).
import { Prisma, type ConversationMessage, type PrismaClient } from "@/generated/prisma/client";
import { AppError } from "@/lib/http/errors";
import { toDbDate } from "@/modules/reading/calendar";
import type { ReadingListRecord, ReadingRecord } from "@/modules/reading/dto";
import type { Topic } from "@/modules/reading/schemas";

export type ListOrder = "desc" | "asc";
export type ListReadingsOptions = { limit: number; cursor?: string | null; topic?: Topic; order?: ListOrder };
export type ReadingPage = { items: ReadingListRecord[]; nextCursor: string | null };
export type OwnedReading = ReadingRecord & { userId: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const LIST_LIMIT_MAX = 50;

export function isUuid(id: string): boolean {
  return UUID_RE.test(id);
}

function requireUserId(userId: string): void {
  // Chặn lỗi lập trình: thiếu userId không bao giờ được biến thành truy vấn không lọc chủ sở hữu.
  if (typeof userId !== "string" || !isUuid(userId)) throw new TypeError("userId from session is required");
}

/** Cursor mờ: base64url của `created_at ISO|id` của phần tử cuối trang. */
export function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(`${createdAt.toISOString()}|${id}`, "utf8").toString("base64url");
}

export function decodeCursor(cursor: string): { createdAt: Date; id: string } | null {
  if (!/^[A-Za-z0-9_-]+$/.test(cursor)) return null;
  const parts = Buffer.from(cursor, "base64url").toString("utf8").split("|");
  if (parts.length !== 2) return null;
  const [iso, id] = parts;
  const createdAt = new Date(iso);
  if (Number.isNaN(createdAt.getTime()) || createdAt.toISOString() !== iso || !isUuid(id)) return null;
  return { createdAt, id: id.toLowerCase() };
}

const cardsInOrder = { orderBy: { displayOrder: "asc" } } as const;
/** Chi tiết reading của owner: lá theo display_order + đánh giá hiện tại (chỉ điểm, FR-ANA-003). */
const OWNED_INCLUDE = { cards: cardsInOrder, feedback: { select: { rating: true } } } satisfies Prisma.ReadingInclude;

const LIST_SELECT = {
  id: true,
  status: true,
  topic: true,
  spreadType: true,
  question: true,
  isDaily: true,
  createdAt: true,
  cards: {
    select: { cardId: true, position: true, orientation: true, displayOrder: true, snapshot: true },
    ...cardsInOrder,
  },
} satisfies Prisma.ReadingSelect;

/** Trang reading của chính user, sắp theo (created_at, id) — id phá thế hoà nên cursor không trùng/sót. */
export async function listReadings(db: PrismaClient, userId: string, opts: ListReadingsOptions): Promise<ReadingPage> {
  requireUserId(userId);
  const order: ListOrder = opts.order ?? "desc";
  const limit = Math.min(Math.max(Math.trunc(opts.limit), 1), LIST_LIMIT_MAX);
  const where: Prisma.ReadingWhereInput = { userId };
  if (opts.topic) where.topic = opts.topic;
  if (opts.cursor) {
    const c = decodeCursor(opts.cursor);
    if (!c) throw new AppError("VALIDATION_ERROR", { fields: ["cursor"] });
    const after = order === "desc" ? { lt: c.createdAt } : { gt: c.createdAt };
    const afterId = order === "desc" ? { lt: c.id } : { gt: c.id };
    where.OR = [{ createdAt: after }, { createdAt: c.createdAt, id: afterId }];
  }
  const rows = await db.reading.findMany({
    where,
    orderBy: [{ createdAt: order }, { id: order }],
    take: limit + 1,
    select: LIST_SELECT,
  });
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return { items, nextCursor: rows.length > limit && last ? encodeCursor(last.createdAt, last.id) : null };
}

/** Reading của user kèm lá theo display_order, hoặc null (không tồn tại / của người khác / id sai dạng). */
export async function findOwnedReading(db: PrismaClient, id: string, userId: string): Promise<OwnedReading | null> {
  requireUserId(userId);
  if (!isUuid(id)) return null;
  return db.reading.findFirst({ where: { id, userId }, include: OWNED_INCLUDE });
}

/** Daily reading của user cho ngày `YYYY-MM-DD` (giờ Việt Nam), hoặc null (FR-DRAW-008). */
export async function findOwnedDailyReading(db: PrismaClient, userId: string, dailyDate: string): Promise<OwnedReading | null> {
  requireUserId(userId);
  return db.reading.findFirst({
    where: { userId, dailyDate: toDbDate(dailyDate) },
    include: OWNED_INCLUDE,
  });
}

/**
 * Xoá cứng reading của user (FR-HIST-006): trong một transaction gỡ liên kết `ai_requests`
 * (giữ số liệu chi phí, không chứa nội dung) rồi xoá reading (kể cả `context`) — cascade xoá reading_cards,
 * conversation_messages và reading_feedback. Trả false nếu không phải của user.
 */
export async function deleteOwnedReading(db: PrismaClient, id: string, userId: string): Promise<boolean> {
  requireUserId(userId);
  if (!isUuid(id)) return false;
  return db.$transaction(async (tx) => {
    const owned = await tx.reading.findFirst({ where: { id, userId }, select: { id: true } });
    if (!owned) return false;
    // Gỡ liên kết và xoá luôn idempotency_key: key mang id reading (`interpret:{id}:{n}`) hoặc chuỗi client
    // đặt — không được sống sót sau khi xoá (R5). Token/latency/status giữ lại cho số liệu chi phí.
    await tx.aiRequest.updateMany({
      where: { readingId: id, reading: { userId } },
      data: { readingId: null, idempotencyKey: null },
    });
    const { count } = await tx.reading.deleteMany({ where: { id, userId } });
    return count === 1;
  });
}

/**
 * Message của reading thuộc user, cũ trước. Cặp user/assistant ghi cùng transaction có thể trùng
 * created_at → phá thế hoà bằng role giảm dần ('user' > 'assistant') rồi id. Null nếu reading không thuộc user.
 */
export async function listMessages(db: PrismaClient, readingId: string, userId: string): Promise<ConversationMessage[] | null> {
  requireUserId(userId);
  if (!isUuid(readingId)) return null;
  const owned = await db.reading.findFirst({ where: { id: readingId, userId }, select: { id: true } });
  if (!owned) return null;
  return db.conversationMessage.findMany({
    where: { readingId, userId },
    orderBy: [{ createdAt: "asc" }, { role: "desc" }, { id: "asc" }],
  });
}

export type SaveFeedbackResult = "saved" | "not_found" | "not_completed";

/**
 * Ghi đánh giá 👍/👎 (1/-1) của owner cho reading (FR-ANA-003): một dòng mỗi reading — gửi lại thì cập nhật (upsert
 * theo `reading_id` unique, một câu INSERT … ON CONFLICT nên hai request đồng thời vẫn ra một dòng). `prompt_version`
 * và `model` chép từ reading, không bao giờ từ client; không lưu nội dung. Reading không thuộc user / không tồn tại /
 * id sai dạng ⇒ "not_found"; chưa COMPLETED ⇒ "not_completed". Reading bị xoá giữa lúc kiểm và lúc ghi (vi phạm khoá
 * ngoại) cũng là "not_found" — không để lại dòng mồ côi.
 */
export async function saveOwnedFeedback(db: PrismaClient, id: string, userId: string, rating: 1 | -1): Promise<SaveFeedbackResult> {
  requireUserId(userId);
  if (!isUuid(id)) return "not_found";
  const reading = await db.reading.findFirst({
    where: { id, userId },
    select: { status: true, promptVersion: true, model: true },
  });
  if (!reading) return "not_found";
  if (reading.status !== "COMPLETED") return "not_completed";
  // Đường COMPLETED duy nhất luôn ghi hai cột này (T-038); thiếu là dữ liệu hỏng — fail closed, không bịa phiên bản.
  if (!reading.promptVersion || !reading.model) throw new Error("completed reading has no prompt_version/model");
  const data = { rating, promptVersion: reading.promptVersion, model: reading.model };
  try {
    await db.readingFeedback.upsert({
      where: { readingId: id },
      create: { readingId: id, userId, ...data },
      update: data,
      select: { id: true },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") return "not_found";
    throw err;
  }
  return "saved";
}
