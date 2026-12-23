// Implements: FR-UI-016, FR-UI-017 — các phần "Nghe luận giải" lấy từ luận giải đã hoàn tất, theo thứ tự đọc: thông điệp
// chính → từng lá theo thứ tự của reading ("<vị trí>: <tên lá> (xuôi|ngược)", đọc trọn phân tích — cả phần đang thu gọn sau
// "Đọc thêm") → câu chuyện của trải bài → cơ hội → thách thức → lời khuyên → câu hỏi suy ngẫm. Đọc từ dữ liệu, không từ DOM,
// nên vùng thu gọn trên trang không làm mất nội dung đọc. Không có disclaimer do AI viết (v3/v4 không có; v2 đã lưu bị
// parser bỏ). Logic thuần, không I/O — văn bản chỉ đi vào speechSynthesis của trình duyệt (R5).
import type { Interpretation, ReadingCard } from "@/components/reading/api-client";
import { matchCardAnalyses, positionText } from "@/components/reading/reading-view";
import type { SpeechSection } from "@/components/reading/speech-queue";
import { resultText } from "@/lib/i18n/result";

type SpokenCard = Pick<ReadingCard, "position" | "position_label" | "name_en" | "name_vi" | "orientation">;

const ORIENTATION_WORD: Record<ReadingCard["orientation"], string> = { upright: "xuôi", reversed: "ngược" };

export function readAloudSections(cards: readonly SpokenCard[], interpretation: Interpretation): SpeechSection[] {
  const s = resultText.sections;
  const analyses = matchCardAnalyses(cards, interpretation.cards_analysis);
  // Lá không có phân tích tương ứng bị bỏ qua — không đọc nhầm phân tích của lá khác.
  const perCard = cards.flatMap((card, k): SpeechSection[] => {
    const analysis = analyses[k];
    if (!analysis) return [];
    return [
      {
        title: `${positionText(card)}: ${card.name_vi} (${ORIENTATION_WORD[card.orientation]})`,
        text: analysis.interpretation,
      },
    ];
  });
  return [
    { title: s.mainMessage, text: interpretation.summary },
    ...perCard,
    { title: resultText.story, text: interpretation.overall_interpretation },
    { title: s.opportunities, text: interpretation.positive_aspects.join("\n") },
    { title: s.challenges, text: interpretation.challenges.join("\n") },
    { title: s.advice, text: interpretation.advice },
    { title: s.reflection, text: interpretation.reflection_questions.join("\n") },
  ];
}
