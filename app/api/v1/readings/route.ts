// Implements: FR-DRAW-003, FR-DRAW-004, FR-DRAW-005, FR-DRAW-006, FR-DRAW-007, FR-DECK-008, FR-HIST-001
// Route mỏng: withApi (origin check) → parse body/query (strip trường lạ) → session → service.
// Body sai được trả 400 trước khi tạo session; userId chỉ lấy từ cookie session (R9).
import { parseJson, parseQuery, withApi } from "@/lib/http/handler";
import { jsonOk } from "@/lib/http/response";
import { ensureSessionUser, getSessionUser } from "@/lib/http/session";
import { historyApi } from "@/modules/history/history-api";
import { listReadingsQuerySchema } from "@/modules/history/schemas";
import { readingApi } from "@/modules/reading/reading-api";
import { createReadingSchema } from "@/modules/reading/schemas";

const PRIVATE_HEADERS = { "cache-control": "private, no-store" };

export const POST = withApi(async ({ req, ip }) => {
  const body = await parseJson(req, createReadingSchema);
  const session = await ensureSessionUser(ip);
  const reading = await readingApi.create({
    userId: session.id,
    ip,
    question: body.question,
    topic: body.topic,
    spreadType: body.spread_type,
  });
  return jsonOk({ reading }, { status: 201, headers: PRIVATE_HEADERS });
});

/** Lịch sử của user hiện tại (FR-HIST-001). Không có session → danh sách rỗng, không tạo user. */
export const GET = withApi(async ({ req }) => {
  const query = parseQuery(req, listReadingsQuerySchema);
  const session = await getSessionUser();
  if (!session) return jsonOk({ readings: [], next_cursor: null }, { headers: PRIVATE_HEADERS });
  const page = await historyApi.list(session.id, query);
  return jsonOk(page, { headers: PRIVATE_HEADERS });
});
