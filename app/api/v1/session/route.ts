// Implements: FR-USER-001, FR-USER-002, FR-USER-005, FR-SEC-001
// Route mỏng: withApi → parse → session helper → service. Không đọc userId từ request (R9).
import { z } from "zod";
import { parseJson, withApi } from "@/lib/http/handler";
import { jsonOk, noContent } from "@/lib/http/response";
import { ensureSessionUser, revokeCurrentSession } from "@/lib/http/session";
import { account } from "@/modules/user/account";

// Không nhận field nào: Zod strip bỏ mọi `user_id`/`userId` client gửi (FR-USER-002).
const createSessionBody = z.object({});

const PRIVATE = { headers: { "cache-control": "private, no-store" } };

/** Tạo session ẩn danh; đã có session hợp lệ thì trả user hiện tại (idempotent). */
export const POST = withApi(async ({ req, ip }) => {
  await parseJson(req, createSessionBody);
  const session = await ensureSessionUser(ip);
  const user = await account.profile(session.id);
  return jsonOk({ user }, PRIVATE);
});

/** Thu hồi session hiện tại và xoá cookie; dữ liệu reading giữ nguyên. */
export const DELETE = withApi(async () => {
  await revokeCurrentSession();
  return noContent(PRIVATE);
});
