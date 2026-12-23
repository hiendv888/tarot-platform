// Implements: FR-READ-001, FR-READ-006, FR-READ-019, FR-HIST-002
// Truy vấn reading/message cho luồng AI. Mọi hàm BẮT BUỘC `userId` lấy từ session và lọc theo nó ngay trong
// câu truy vấn (R9): reading của người khác và id không tồn tại cho cùng kết quả null ⇒ 404 đồng nhất.
// Cần thêm cột trạng thái claim (`interpret_started_at`, token) mà repository lịch sử không trả.
import type { PrismaClient } from "@/generated/prisma/client";
import { isUuid } from "@/modules/history/reading-repository";
import { HISTORY_LIMIT } from "./context-builder";
import type { PromptMessage } from "./types";

function requireUserId(userId: string): void {
  // Lỗi lập trình: thiếu userId không bao giờ được biến thành truy vấn không lọc chủ sở hữu.
  if (typeof userId !== "string" || !isUuid(userId)) throw new TypeError("userId from session is required");
}

/** Reading của user kèm lá theo display_order, hoặc null (không tồn tại / của người khác / id sai dạng). */
export async function findReadingForAi(db: PrismaClient, id: string, userId: string) {
  requireUserId(userId);
  if (!isUuid(id)) return null;
  return db.reading.findFirst({
    where: { id, userId },
    include: { cards: { orderBy: { displayOrder: "asc" } } },
  });
}

export type AiReading = NonNullable<Awaited<ReturnType<typeof findReadingForAi>>>;

type MessageRow = { role: string; content: string; createdAt: Date };

/**
 * Hàng đọc mới nhất trước; cặp user/assistant ghi cùng transaction trùng created_at nên phá thế hoà bằng
 * role tăng dần ('assistant' trước — tức "mới hơn") rồi id. Đảo lại thành cũ → mới cho prompt.
 */
const NEWEST_FIRST = [{ createdAt: "desc" }, { role: "asc" }, { id: "desc" }] as const;

function chronological(rows: MessageRow[]): PromptMessage[] {
  return rows.reverse().map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content, createdAt: m.createdAt }));
}

/** ≤ 5 message mới nhất của user ở MỌI reading khác reading hiện tại (FR-READ-006), xếp cũ → mới. */
export async function recentUserHistory(
  db: PrismaClient,
  userId: string,
  excludeReadingId: string,
  limit: number = HISTORY_LIMIT,
): Promise<PromptMessage[]> {
  requireUserId(userId);
  const rows = await db.conversationMessage.findMany({
    where: { userId, OR: [{ readingId: null }, { readingId: { not: excludeReadingId } }] },
    orderBy: [...NEWEST_FIRST],
    take: limit,
    select: { role: true, content: true, createdAt: true },
  });
  return chronological(rows);
}
