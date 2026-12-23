// Implements: FR-READ-001, FR-READ-004, FR-READ-010, FR-HIST-002
// Route mỏng: parse body → session (chỉ đọc; không có session = 404 như reading không tồn tại, R9) →
// service. 200 completed / 202 interpreting; lỗi theo envelope chung, không bao giờ kèm nội dung dở dang.
import { AppError } from "@/lib/http/errors";
import { parseJson, withApi } from "@/lib/http/handler";
import { jsonOk } from "@/lib/http/response";
import { getSessionUser } from "@/lib/http/session";
import { aiApi } from "@/modules/ai/ai-api";
import { interpretBodySchema } from "@/modules/ai/schemas";

/** 3 attempt × OPENAI_TIMEOUT_MS (30 s) + backoff (DESIGN §5). */
export const maxDuration = 120;

const PRIVATE_HEADERS = { "cache-control": "private, no-store" };

export const POST = withApi<{ id: string }>(async ({ req, params, ip }) => {
  const body = await parseJson(req, interpretBodySchema);
  const session = await getSessionUser();
  if (!session) throw new AppError("NOT_FOUND");
  const result = await aiApi.interpret({
    readingId: params.id,
    userId: session.id,
    ip,
    idempotencyKey: body.idempotency_key,
  });
  return jsonOk(result, { status: result.status === "completed" ? 200 : 202, headers: PRIVATE_HEADERS });
});
