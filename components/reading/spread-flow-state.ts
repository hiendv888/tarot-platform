// Implements: FR-UI-015, FR-DRAW-011, FR-UI-005 — logic thuần của bước chọn lá trên /reading/spread: bấm một lá úp và
// "Rút ngẫu nhiên tất cả" đi qua cùng một hàm, nên chỉ đúng lần làm bộ chọn khoá mới đòi gửi request (spread-flow còn
// chặn thêm bằng request gate). Body tạo reading dựng tường minh từ nháp + spread.
// R1: không có trường lá nào trong body; chỉ số lá úp chỉ là trình diễn, không bao giờ rời trình duyệt.
import type { CreateReadingBody } from "@/components/reading/api-client";
import type { ReadingDraft } from "@/components/reading/draft";
import { applyPick, applyPickAll, type SelectionState } from "@/components/reading/selection";
import type { SpreadType } from "@/modules/reading/spread-config";

export type DeckEvent = { type: "pick"; index: number } | { type: "drawAll" };

/** `shouldSend` chỉ `true` ở sự kiện làm bộ chọn chuyển sang khoá; sự kiện không có tác dụng trả đúng state cũ. */
export function applyDeckEvent(state: SelectionState, event: DeckEvent): { state: SelectionState; shouldSend: boolean } {
  return event.type === "pick" ? applyPick(state, event.index) : applyPickAll(state);
}

/** Body `POST /api/v1/readings`: câu hỏi, chủ đề, bối cảnh của nháp và spread đã chọn — không gì khác. */
export function readingRequestBody(draft: ReadingDraft, spread: SpreadType): CreateReadingBody {
  return { question: draft.question, topic: draft.topic, spread_type: spread, context: draft.context };
}
