// Implements: FR-READ-005, FR-READ-014, FR-DECK-009, FR-DECK-014
// Grounding lấy nghĩa core + imagery + đoạn theo chủ đề từ snapshot lúc rút (không đọc lại dataset lúc luận giải).
import { describe, expect, it } from "vitest";
import { toFollowUpCards, toPromptCards } from "@/modules/ai/grounding";
import { buildSnapshot } from "@/modules/reading/snapshot";
import { createCatalog } from "@/modules/tarot/catalog";
import { fixtureCards, fixtureCore, fixtureTopics, fixtureVi } from "@/tests/helpers/deck-fixture";

const raw = fixtureCards();
const catalog = createCatalog(raw, fixtureVi(raw), { core: fixtureCore(raw), topics: fixtureTopics(raw) });
const row = (cardId: string, orientation: "upright" | "reversed", topic: "love" | "general", displayOrder = 0) => ({
  position: "message",
  orientation,
  displayOrder,
  snapshot: buildSnapshot(catalog.byId.get(cardId)!, { cardId, position: "message", orientation, displayOrder }, "one_card", topic),
});

describe("grounding from snapshot", () => {
  it("uses the modern core pair, imagery and the topic passage stored in the snapshot", () => {
    const [card] = toPromptCards([row("major_17", "upright", "love")]);
    expect(card.meaning).toBe("The Star nghĩa hiện đại xuôi.");
    expect(card.keywords).toEqual(["The Star hiện đại xuôi"]);
    expect(card.imagery).toBe("The Star hình ảnh.");
    expect(card.topicMeaning).toBe("The Star love xuôi.");
  });

  it("falls back to Waite's keywords and meaning together when the core pair is null", () => {
    const [card] = toPromptCards([row("major_00", "reversed", "general")]);
    expect(card.meaning).toBe("The Fool reversed meaning.");
    expect(card.keywords).toEqual(["the-fool down"]);
    expect(card.imagery).toBe("The Fool hình ảnh.");
    expect(card.topicMeaning).toBeNull();
  });

  it("reads snapshots stored before the layer fields existed as Waite-only grounding", () => {
    const legacy: Record<string, unknown> = { ...row("major_17", "upright", "love").snapshot };
    for (const k of ["coreKeywords", "coreMeaning", "imagery", "coreContentVersion", "topicMeaning", "topicContentVersion"]) delete legacy[k];
    const [card] = toPromptCards([{ position: "message", orientation: "upright", displayOrder: 0, snapshot: legacy }]);
    expect(card.meaning).toBe("The Star upright meaning.");
    expect(card.imagery).toBeNull();
    expect(card.topicMeaning).toBeNull();
  });

  it("gives follow-up cards no imagery or meaning (FR-READ-014)", () => {
    const [card] = toFollowUpCards([row("major_17", "upright", "love")]);
    expect(Object.keys(card).sort()).toEqual(["nameEn", "nameVi", "orientation", "position", "positionLabel"]);
  });
});
