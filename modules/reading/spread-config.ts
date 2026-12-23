// Implements: FR-DRAW-001, FR-DRAW-010, BR-DRAW-001, BR-DRAW-002
// Cấu hình spread tập trung, có version. Mọi service/component đọc số lá, vị trí, nhóm và mô tả từ đây.
// v2 (INPUT 2026-12-23 — trải bài chuyên sâu): thêm nhóm, mục đích, bố cục, mô tả vị trí và 6 spread mới.
// Thập tự Celtic theo "The Ancient Celtic Method of Divination" trong sách Waite (public domain); Năm lá theo
// PLAN-1 §3.3; các spread còn lại do hệ thống tự thiết kế (A15). Key vị trí là định danh ổn định, đã lưu trong DB.

export const SPREAD_CONFIG_VERSION = 2;

export type SpreadGroup = "quick" | "deep";
export type SpreadLayout = "row" | "grid" | "celtic_cross";
export type SpreadPosition = { readonly key: string; readonly label: string; readonly hint: string };
export type SpreadDefinition = {
  readonly group: SpreadGroup;
  readonly label: string;
  readonly purpose: string;
  readonly layout: SpreadLayout;
  readonly cardCount: number;
  readonly positions: readonly SpreadPosition[];
};

function spread<const P extends readonly SpreadPosition[]>(
  def: Omit<SpreadDefinition, "cardCount" | "positions"> & { positions: P },
): SpreadDefinition & { positions: P; cardCount: P["length"] } {
  return { ...def, cardCount: def.positions.length as P["length"] };
}

export const SPREAD_CONFIG = {
  one_card: spread({
    group: "quick",
    label: "Một lá",
    purpose: "Một thông điệp ngắn, tập trung cho câu hỏi của bạn.",
    layout: "row",
    positions: [{ key: "message", label: "Thông điệp", hint: "Lời nhắn chính dành cho câu hỏi lúc này." }],
  }),
  three_cards: spread({
    group: "quick",
    label: "Ba lá",
    purpose: "Quá khứ, hiện tại và hướng phát triển của vấn đề.",
    layout: "row",
    positions: [
      { key: "past", label: "Quá khứ", hint: "Điều đã dẫn tới tình hình hiện tại." },
      { key: "present", label: "Hiện tại", hint: "Điều đang diễn ra và cần nhìn rõ." },
      { key: "future", label: "Tương lai", hint: "Hướng phát triển nếu mọi thứ tiếp tục như hiện nay." },
    ],
  }),
  week_ahead: spread({
    group: "quick",
    label: "Nhịp tuần",
    purpose: "Chủ đề và trọng tâm cho tuần sắp tới.",
    layout: "row",
    positions: [
      { key: "theme", label: "Chủ đề của tuần", hint: "Năng lượng bao trùm cả tuần." },
      { key: "focus", label: "Điều cần chú tâm", hint: "Việc hoặc cảm xúc nên dành sự chú ý." },
      { key: "opportunity", label: "Cơ hội", hint: "Điều thuận lợi có thể nắm bắt." },
      { key: "reminder", label: "Lời nhắc cuối tuần", hint: "Điều nên nhớ để khép tuần nhẹ nhàng." },
    ],
  }),
  five_cards: spread({
    group: "deep",
    label: "Năm lá",
    purpose: "Tình hình, trở ngại, tác động bên ngoài, lời khuyên và kết quả tiềm năng.",
    layout: "grid",
    positions: [
      { key: "situation", label: "Tình hình hiện tại", hint: "Bức tranh chung của vấn đề lúc này." },
      { key: "obstacle", label: "Trở ngại", hint: "Điều đang cản bước hoặc gây khó khăn." },
      { key: "external", label: "Ảnh hưởng bên ngoài", hint: "Người, hoàn cảnh hoặc yếu tố ngoài bạn đang tác động." },
      { key: "advice", label: "Lời khuyên", hint: "Cách tiếp cận nên thử." },
      { key: "outcome", label: "Kết quả tiềm năng", hint: "Hướng có thể tới nếu làm theo lời khuyên." },
    ],
  }),
  crossroads: spread({
    group: "deep",
    label: "Ngã rẽ",
    purpose: "Hai hướng lựa chọn và cái giá của mỗi bên, khi bạn đang phân vân.",
    layout: "grid",
    positions: [
      { key: "now", label: "Bạn đang đứng ở đâu", hint: "Hoàn cảnh và tâm thế trước lựa chọn." },
      { key: "path_a", label: "Hướng thứ nhất", hint: "Điều có thể mở ra nếu chọn hướng thứ nhất." },
      { key: "cost_a", label: "Cái giá của hướng thứ nhất", hint: "Điều phải đánh đổi hoặc chấp nhận ở hướng thứ nhất." },
      { key: "path_b", label: "Hướng thứ hai", hint: "Điều có thể mở ra nếu chọn hướng thứ hai." },
      { key: "cost_b", label: "Cái giá của hướng thứ hai", hint: "Điều phải đánh đổi hoặc chấp nhận ở hướng thứ hai." },
    ],
  }),
  untangle: spread({
    group: "deep",
    label: "Gỡ rối",
    purpose: "Nhìn ra gốc rễ của một chuyện đang rối mà chưa gọi được tên.",
    layout: "grid",
    positions: [
      { key: "sign", label: "Biểu hiện", hint: "Điều bạn đang thấy hoặc cảm nhận rõ nhất." },
      { key: "root", label: "Gốc rễ", hint: "Nguyên nhân sâu hơn bên dưới biểu hiện." },
      { key: "holding", label: "Điều đang níu giữ", hint: "Thói quen, nỗi sợ hoặc ràng buộc giữ mọi thứ như cũ." },
      { key: "step", label: "Cách thử gỡ", hint: "Một bước nhỏ có thể làm để nút thắt lỏng ra." },
    ],
  }),
  relationship: spread({
    group: "deep",
    label: "Hai người",
    purpose: "Hai phía và điều ở giữa, cho câu hỏi về một mối quan hệ cụ thể.",
    layout: "grid",
    positions: [
      { key: "you", label: "Bạn", hint: "Bạn đang ở đâu trong mối quan hệ này." },
      { key: "other", label: "Người kia", hint: "Người kia có thể đang ở đâu (góc nhìn tham khảo, không khẳng định thay họ)." },
      { key: "you_bring", label: "Điều bạn mang vào", hint: "Mong muốn, cảm xúc hoặc thói quen bạn đem vào mối quan hệ." },
      { key: "other_brings", label: "Điều người kia mang vào", hint: "Điều người kia có thể đang đem vào mối quan hệ." },
      { key: "between", label: "Điều ở giữa hai người", hint: "Sợi dây kết nối hoặc khoảng cách giữa hai người." },
      { key: "direction", label: "Hướng phát triển", hint: "Mối quan hệ có thể đi về đâu nếu giữ nhịp hiện tại." },
    ],
  }),
  celtic_cross: spread({
    group: "deep",
    label: "Thập tự Celtic",
    purpose: "Toàn cảnh một vấn đề lớn, nhiều lớp — mười góc nhìn trong một lần trải.",
    layout: "celtic_cross",
    positions: [
      { key: "present", label: "Hiện trạng", hint: "Không khí và ảnh hưởng đang bao trùm vấn đề." },
      { key: "challenge", label: "Thách thức", hint: "Điều cắt ngang, cản trở hoặc cần vượt qua." },
      { key: "crown", label: "Điều hướng tới", hint: "Mục tiêu, lý tưởng hoặc điều tốt nhất có thể đạt." },
      { key: "foundation", label: "Nền tảng", hint: "Gốc rễ, điều đã thuộc về bạn làm nền cho vấn đề." },
      { key: "recent_past", label: "Quá khứ gần", hint: "Ảnh hưởng vừa đi qua." },
      { key: "near_future", label: "Tương lai gần", hint: "Ảnh hưởng sắp bước vào." },
      { key: "self", label: "Bản thân", hint: "Thái độ và vị thế của bạn trong chuyện này." },
      { key: "environment", label: "Môi trường xung quanh", hint: "Người và hoàn cảnh quanh bạn tác động thế nào." },
      { key: "hopes_fears", label: "Hy vọng và lo sợ", hint: "Điều bạn mong và điều bạn e ngại." },
      { key: "outcome", label: "Kết quả tiềm năng", hint: "Hướng mọi thứ có thể đi tới, tổng hợp từ các lá trên." },
    ],
  }),
} as const satisfies Record<string, SpreadDefinition>;

export type SpreadType = keyof typeof SPREAD_CONFIG;
export type PositionKey = (typeof SPREAD_CONFIG)[SpreadType]["positions"][number]["key"];
export const SPREAD_TYPES = Object.keys(SPREAD_CONFIG) as SpreadType[];

export function isSpreadType(value: string): value is SpreadType {
  return Object.hasOwn(SPREAD_CONFIG, value);
}

export function spreadsByGroup(group: SpreadGroup): SpreadType[] {
  return SPREAD_TYPES.filter((type) => SPREAD_CONFIG[type].group === group);
}

export function positionLabel(spread: SpreadType, key: string): string {
  return SPREAD_CONFIG[spread].positions.find((p) => p.key === key)?.label ?? key;
}

export function positionHint(spread: SpreadType, key: string): string | undefined {
  return SPREAD_CONFIG[spread].positions.find((p) => p.key === key)?.hint;
}
