// Implements: FR-DRAW-008
// Lá bài trong ngày. Không nhận tham số nào từ client (body bị strip): câu hỏi, chủ đề, spread cố định,
// ngày theo giờ Việt Nam ở server. Lần đầu trong ngày → 201, gọi lại → 200 cùng reading.
import { z } from "zod";
import { parseJson, withApi } from "@/lib/http/handler";
import { jsonOk } from "@/lib/http/response";
import { ensureSessionUser } from "@/lib/http/session";
import { readingApi } from "@/modules/reading/reading-api";

const dailyBody = z.object({}).strip();
const PRIVATE_HEADERS = { "cache-control": "private, no-store" };

export const POST = withApi(async ({ req, ip }) => {
  await parseJson(req, dailyBody);
  const session = await ensureSessionUser(ip);
  const { reading, created } = await readingApi.createDaily({ userId: session.id, ip });
  return jsonOk({ reading }, { status: created ? 201 : 200, headers: PRIVATE_HEADERS });
});
