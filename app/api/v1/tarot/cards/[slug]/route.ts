// Implements: FR-DECK-012
import { AppError } from "@/lib/http/errors";
import { withApi } from "@/lib/http/handler";
import { jsonOk } from "@/lib/http/response";
import { findCard, toCardDetail } from "@/modules/tarot";

export const GET = withApi<{ slug: string }>(async ({ params }) => {
  const card = findCard(params.slug);
  if (!card) throw new AppError("NOT_FOUND");
  return jsonOk({ card: toCardDetail(card) });
});
