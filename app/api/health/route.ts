// Implements: FR-OPS-005
import { withApi } from "@/lib/http/handler";
import { getHealth } from "@/lib/health";

export const GET = withApi(async () => {
  const { httpStatus, body } = await getHealth();
  return Response.json(body, { status: httpStatus, headers: { "cache-control": "no-store" } });
});
