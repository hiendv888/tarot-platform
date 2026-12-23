// Implements: FR-READ-005, FR-READ-006, FR-READ-014
// Kiểu dữ liệu đưa vào prompt. Lá bài lấy từ snapshot `reading_cards` (R1, R2) — không bao giờ từ client.

export type ReadingTopic = "love" | "career" | "finance" | "family" | "general";
export type { SpreadType as SpreadKind } from "@/modules/reading/spread-config";
export type CardOrientation = "upright" | "reversed";

/** Snapshot một lá đã rút: tên, vị trí, chiều và ý nghĩa THEO CHIỀU đó từ deck content có version. */
export type PromptCard = {
  nameEn: string;
  nameVi: string;
  position: string;
  positionLabel: string;
  orientation: CardOrientation;
  keywords: string[];
  meaning: string;
  /** Mô tả hình của lá (lớp core, FR-DECK-014); chỉ luận giải lần đầu, follow-up không gửi. */
  imagery?: string | null;
  /** Đoạn ý nghĩa theo chủ đề từ snapshot (FR-DECK-009); null/undefined → chỉ dùng nghĩa chung. */
  topicMeaning?: string | null;
};

/** Lá trong context follow-up: không kèm ý nghĩa dài (FR-READ-014). */
export type FollowUpCard = Pick<PromptCard, "nameEn" | "nameVi" | "position" | "positionLabel" | "orientation">;

export type PromptMessage = { role: "user" | "assistant"; content: string; createdAt: Date };
