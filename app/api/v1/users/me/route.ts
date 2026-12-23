// Implements: FR-USER-004, FR-USER-002, FR-USER-003
// Route mỏng: chỉ đọc session, không bao giờ tạo user trong request này.
import { withApi } from "@/lib/http/handler";
import { jsonOk } from "@/lib/http/response";
import { getSessionUser } from "@/lib/http/session";
import { account } from "@/modules/user/account";

const PRIVATE = { headers: { "cache-control": "private, no-store" } };

export const GET = withApi(async () => {
  const session = await getSessionUser();
  const user = session ? await account.profile(session.id) : null;
  return jsonOk({ user }, PRIVATE);
});
