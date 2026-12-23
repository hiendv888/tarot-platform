// Implements: FR-HIST-002, FR-HIST-005
// Hội thoại của một reading, cũ trước. Chỉ owner; mọi trường hợp khác là 404 đồng nhất (R9).
import { AppError } from "@/lib/http/errors";
import { withApi } from "@/lib/http/handler";
import { jsonOk } from "@/lib/http/response";
import { getSessionUser } from "@/lib/http/session";
import { historyApi } from "@/modules/history/history-api";

const PRIVATE_HEADERS = { "cache-control": "private, no-store" };

export const GET = withApi<{ id: string }>(async ({ params }) => {
  const session = await getSessionUser();
  if (!session) throw new AppError("NOT_FOUND");
  const body = await historyApi.messages(params.id, session.id);
  return jsonOk(body, { headers: PRIVATE_HEADERS });
});
