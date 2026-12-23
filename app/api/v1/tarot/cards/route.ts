// Implements: FR-DECK-012
import { withApi } from "@/lib/http/handler";
import { jsonOk } from "@/lib/http/response";
import { getCatalog, toCardSummary } from "@/modules/tarot";

export const GET = withApi(async () => {
  const catalog = getCatalog();
  return jsonOk({ content_version: catalog.contentVersion, cards: catalog.cards.map(toCardSummary) });
});
