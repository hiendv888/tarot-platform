// Implements: FR-READ-013, FR-READ-015, FR-READ-016, FR-HIST-002
// Route mỏng: parse body (question 1..500, idempotency_key 8..100 ký tự [A-Za-z0-9:_-]) → session (chỉ
// đọc; không có session = 404 như reading không tồn tại, R9) → service. 200 câu trả lời / 202 processing
// (cùng key đang xử lý).
import { AppError } from "@/lib/http/errors";
import { parseJson, withApi } from "@/lib/http/handler";
import { jsonOk } from "@/lib/http/response";
import { getSessionUser } from "@/lib/http/session";
import { aiApi } from "@/modules/ai/ai-api";
import { followUpBodySchema } from "@/modules/ai/schemas";

/** 3 attempt × OPENAI_TIMEOUT_MS (30 s) + backoff (DESIGN §5). */
export const maxDuration = 120;

const PRIVATE_HEADERS = { "cache-control": "private, no-store" };

export const POST = withApi<{ id: string }>(async ({ req, params, ip }) => {
  const body = await parseJson(req, followUpBodySchema);
  const session = await getSessionUser();
  if (!session) throw new AppError("NOT_FOUND");
  const result = await aiApi.followUp({
    readingId: params.id,
    userId: session.id,
    ip,
    question: body.question,
    idempotencyKey: body.idempotency_key,
  });
  return jsonOk(result, { status: "message" in result ? 200 : 202, headers: PRIVATE_HEADERS });
});
