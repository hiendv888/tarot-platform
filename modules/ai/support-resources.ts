// Implements: FR-READ-002, FR-DRAW-007, FR-READ-003
// Kênh hỗ trợ hiển thị khi câu hỏi bị phân loại khủng hoảng (R4). Danh sách [ASSUMED A7], chờ chủ dự án duyệt.

export type SupportResource = {
  readonly label: string;
  readonly number: string;
  readonly href: `tel:${string}`;
  readonly description: string;
};

export const SUPPORT_RESOURCES: readonly SupportResource[] = Object.freeze([
  Object.freeze({
    label: "Cấp cứu",
    number: "115",
    href: "tel:115",
    description: "Khi bạn hoặc ai đó đang gặp nguy hiểm đến tính mạng.",
  } as const),
  Object.freeze({
    label: "Công an",
    number: "113",
    href: "tel:113",
    description: "Khi có bạo lực hoặc bạn đang bị đe doạ.",
  } as const),
  Object.freeze({
    label: "Tổng đài quốc gia bảo vệ trẻ em",
    number: "111",
    href: "tel:111",
    description: "Miễn phí, 24/7 — khi trẻ em bị xâm hại hoặc bạo hành.",
  } as const),
]);

export const CRISIS_MESSAGE =
  "Có vẻ bạn đang trải qua điều rất khó khăn. Bạn không phải đối mặt với nó một mình. " +
  "Lúc này, một lá bài không phải là điều bạn cần — hãy nói chuyện ngay với người bạn tin tưởng " +
  "hoặc gọi một trong các kênh hỗ trợ dưới đây.";
