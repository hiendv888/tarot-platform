// Implements: FR-USER-007, FR-USER-002
// Route mỏng: withApi → parse Zod strict → session → service. Key lạ (kể cả `user_id`) → 400.
import { AppError } from "@/lib/http/errors";
import { parseJson, withApi } from "@/lib/http/handler";
import { jsonOk } from "@/lib/http/response";
import { getSessionUser } from "@/lib/http/session";
import { account } from "@/modules/user/account";
import { preferencesPatchSchema } from "@/modules/user/preferences";

const PRIVATE = { headers: { "cache-control": "private, no-store" } };

export const PATCH = withApi(async ({ req }) => {
  const patch = await parseJson(req, preferencesPatchSchema);
  const session = await getSessionUser();
  if (!session) throw new AppError("UNAUTHORIZED");
  const preferences = await account.updatePreferences(session.id, patch);
  if (!preferences) throw new AppError("NOT_FOUND");
  return jsonOk({ preferences }, PRIVATE);
});
