// Implements: FR-USER-004, FR-USER-002, FR-USER-003, FR-SEC-005
// Route mỏng: chỉ đọc session; không bao giờ tạo user, không nhận userId từ request (R9).
import { withApi } from "@/lib/http/handler";
import { jsonOk, noContent } from "@/lib/http/response";
import { clearSessionCookie, getSessionUser } from "@/lib/http/session";
import { account } from "@/modules/user/account";

const PRIVATE = { headers: { "cache-control": "private, no-store" } };

export const GET = withApi(async () => {
  const session = await getSessionUser();
  const user = session ? await account.profile(session.id) : null;
  return jsonOk({ user }, PRIVATE);
});

/** Xoá cứng toàn bộ dữ liệu của user hiện tại và xoá cookie. Không có session → 204 (idempotent). */
export const DELETE = withApi(async () => {
  const session = await getSessionUser();
  if (session) await account.deleteAllData(session.id);
  await clearSessionCookie();
  return noContent(PRIVATE);
});
