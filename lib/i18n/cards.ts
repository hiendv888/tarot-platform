// Implements: FR-DECK-010, FR-DECK-011, FR-CONT-004
// Chuỗi tiếng Việt của thư viện lá (/cards, /cards/[slug]). Tách riêng để component client của /cards
// không kéo theo chuỗi các trang khác vào bundle. Không có domain logic ở đây.

export const cardsPage = {
  meta: {
    title: "Thư viện 78 lá bài tarot",
    description:
      "Tra cứu ý nghĩa 78 lá tarot: 22 lá Ẩn Chính và bốn bộ Gậy, Cốc, Kiếm, Tiền, kèm tên tiếng Việt, tiếng Anh và hình Rider–Waite–Smith.",
  },
  title: "Thư viện lá bài",
  lead: "78 lá tarot gồm 22 lá Ẩn Chính và bốn bộ Ẩn Phụ. Chọn một lá để xem ý nghĩa xuôi, ngược và nguồn gốc.",
  search: {
    label: "Tìm lá bài theo tên",
    placeholder: "Ví dụ: kho, the fool, cốc…",
    hint: "Gõ tên tiếng Việt (có dấu hoặc không dấu) hoặc tên tiếng Anh.",
    resultCount: (count: number) => `Đang hiển thị ${count} lá.`,
    empty: "Không tìm thấy lá nào khớp với từ khoá.",
    clear: "Xoá từ khoá",
  },
  cardCount: (count: number) => `${count} lá`,
} as const;

/** Nhóm lá trên /cards: Ẩn Chính rồi bốn bộ Ẩn Phụ. */
export const cardGroupLabels = {
  major: { title: "Ẩn Chính", titleEn: "Major Arcana" },
  wands: { title: "Bộ Gậy", titleEn: "Wands" },
  cups: { title: "Bộ Cốc", titleEn: "Cups" },
  swords: { title: "Bộ Kiếm", titleEn: "Swords" },
  pentacles: { title: "Bộ Tiền", titleEn: "Pentacles" },
} as const;

export const cardDetail = {
  titleSuffix: "Ý nghĩa lá bài tarot",
  backToLibrary: "Thư viện lá bài",
  breadcrumbLabel: "Đường dẫn",
  majorNumber: (n: number) => `Lá số ${n}`,
  imageAlt: (nameVi: string, nameEn: string) => `Lá ${nameVi} (${nameEn}), tranh bộ Rider–Waite–Smith`,
  draftTitle: "Bản dịch nháp — đang chờ duyệt",
  draftBody: "Bản dịch tiếng Việt đang chờ duyệt. Hãy đối chiếu với nguyên văn tiếng Anh bên dưới mỗi phần.",
  noTranslationTitle: "Chưa có bản dịch tiếng Việt",
  noTranslationBody: "Nội dung dưới đây là nguyên văn tiếng Anh.",
  keywordsTitle: "Từ khoá",
  upright: "Xuôi",
  reversed: "Ngược",
  meaningUprightTitle: "Ý nghĩa xuôi",
  meaningReversedTitle: "Ý nghĩa ngược",
  originalLabel: "Nguyên văn tiếng Anh",
  descriptionTitle: "Mô tả hình ảnh",
  descriptionNote: "Nguyên văn tiếng Anh của A. E. Waite.",
  sourceTitle: "Nguồn và giấy phép",
  sourceText: "Văn bản",
  sourceSection: "Mục",
  sourceLicense: "Giấy phép văn bản",
  sourceImage: "Hình ảnh",
  imageArtist: "Pamela Colman Smith, bộ Rider–Waite–Smith (1909)",
  imageSourceLink: "Wikimedia Commons",
  imageLicense: "Giấy phép hình ảnh",
  contentVersion: "Phiên bản nội dung",
  metaDescription: (nameVi: string, nameEn: string, keywords: readonly string[]) =>
    `Ý nghĩa lá ${nameVi} (${nameEn}) khi xuôi và khi ngược${keywords.length ? `: ${keywords.join(", ")}` : ""}. Kèm nguyên văn của A. E. Waite và hình Rider–Waite–Smith.`,
} as const;
