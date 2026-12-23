// Implements: FR-ANA-003, FR-HIST-002
// Route mỏng: parse body `{ rating: "up" | "down" }` → session (chỉ đọc; không có session = 404 như reading không
// tồn tại, R9) → service. 200 `{ rating }`; reading của người khác / không tồn tại → 404; chưa COMPLETED → 409
// READING_NOT_COMPLETED; vượt `feedback_user` → 429. prompt_version/model do server chép từ reading.
import { AppError } from "@/lib/http/errors";
import { parseJson, withApi } from "@/lib/http/handler";
import { jsonOk } from "@/lib/http/response";
import { getSessionUser } from "@/lib/http/session";
import { historyApi } from "@/modules/history/history-api";
import { feedbackBodySchema } from "@/modules/history/schemas";

const PRIVATE_HEADERS = { "cache-control": "private, no-store" };

export const POST = withApi<{ id: string }>(async ({ req, params }) => {
  const body = await parseJson(req, feedbackBodySchema);
  const session = await getSessionUser();
  if (!session) throw new AppError("NOT_FOUND");
  const result = await historyApi.feedback(params.id, session.id, body.rating);
  return jsonOk(result, { headers: PRIVATE_HEADERS });
});
