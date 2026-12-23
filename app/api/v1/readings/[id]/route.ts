// Implements: FR-HIST-002, FR-HIST-003, FR-HIST-006
// Route mỏng: chỉ đọc session (không tạo user). Không có session, reading của người khác, id không
// tồn tại hay sai dạng đều cho cùng một 404 NOT_FOUND (R9).
import { AppError } from "@/lib/http/errors";
import { withApi } from "@/lib/http/handler";
import { jsonOk, noContent } from "@/lib/http/response";
import { getSessionUser } from "@/lib/http/session";
import { historyApi } from "@/modules/history/history-api";

const PRIVATE_HEADERS = { "cache-control": "private, no-store" };

async function requireSessionUserId(): Promise<string> {
  const session = await getSessionUser();
  if (!session) throw new AppError("NOT_FOUND");
  return session.id;
}

export const GET = withApi<{ id: string }>(async ({ params }) => {
  const reading = await historyApi.get(params.id, await requireSessionUserId());
  return jsonOk({ reading }, { headers: PRIVATE_HEADERS });
});

/** Xoá cứng reading + lá + hội thoại; ai_requests được gỡ liên kết (FR-HIST-006). */
export const DELETE = withApi<{ id: string }>(async ({ params }) => {
  await historyApi.remove(params.id, await requireSessionUserId());
  return noContent({ headers: PRIVATE_HEADERS });
});
