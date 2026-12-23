// Implements: FR-READ-005, FR-READ-014, FR-DRAW-009, FR-DECK-009, FR-DECK-014
// Lá đưa vào prompt chỉ lấy từ `reading_cards` của chính reading (R1, R2): vị trí/chiều từ cột (nguồn sự
// thật), tên + ý nghĩa theo chiều đã rút từ snapshot lúc rút. Snapshot hỏng hoặc lệch vị trí/chiều với cột
// ⇒ DeckContentMissingError (fail closed trước lời gọi LLM, R7). Không đọc lá từ request, không ghi lại lá.
import { parseSnapshot, type CardSnapshot } from "@/modules/reading/snapshot";
import { DeckContentMissingError } from "./context-builder";
import type { FollowUpCard, PromptCard } from "./types";

export type DrawnCardRow = { position: string; orientation: string; displayOrder: number; snapshot: unknown };

function snapshotOf(row: DrawnCardRow): CardSnapshot {
  const s = parseSnapshot(row.snapshot);
  if (!s || s.position !== row.position || s.orientation !== row.orientation) throw new DeckContentMissingError();
  return s;
}

const inDisplayOrder = (rows: readonly DrawnCardRow[]) => [...rows].sort((a, b) => a.displayOrder - b.displayOrder);

/** Grounding đầy đủ cho luận giải lần đầu: tên, vị trí, chiều, keywords + meaning theo chiều đã rút (cặp core
 * hiện đại khi snapshot có, không thì nguyên văn Waite — không trộn), imagery và đoạn theo chủ đề. */
export function toPromptCards(rows: readonly DrawnCardRow[]): PromptCard[] {
  if (rows.length === 0) throw new DeckContentMissingError();
  return inDisplayOrder(rows).map((row) => {
    const s = snapshotOf(row);
    return {
      nameEn: s.nameEn,
      nameVi: s.nameVi,
      position: s.position,
      positionLabel: s.positionLabel,
      orientation: s.orientation,
      keywords: s.coreKeywords && s.coreMeaning ? s.coreKeywords : s.keywords,
      meaning: s.coreKeywords && s.coreMeaning ? s.coreMeaning : s.meaning,
      imagery: s.imagery ?? null,
      topicMeaning: s.topicMeaning ?? null,
    };
  });
}

/** Lá cho context follow-up: chỉ tên, vị trí, chiều — không kèm ý nghĩa dài (FR-READ-014). */
export function toFollowUpCards(rows: readonly DrawnCardRow[]): FollowUpCard[] {
  if (rows.length === 0) throw new DeckContentMissingError();
  return inDisplayOrder(rows).map((row) => {
    const s = snapshotOf(row);
    return { nameEn: s.nameEn, nameVi: s.nameVi, position: s.position, positionLabel: s.positionLabel, orientation: s.orientation };
  });
}
