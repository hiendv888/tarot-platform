// Implements: FR-READ-005, FR-READ-006, FR-READ-008
// Che tên lá của reading khác trong history trước khi vào <previous_context> (review M3, R2).
import { describe, expect, it } from "vitest";
import {
  createForeignCardDetector,
  createHistoryRedactor,
  FOREIGN_CARD_PLACEHOLDER,
  redactForeignCardNames,
} from "@/modules/ai/history-redaction";
import { getCatalog } from "@/modules/tarot";

const deck = getCatalog().cards;
const star = [{ nameEn: "The Star", nameVi: "Ngôi Sao" }];

describe("history redaction", () => {
  it("replaces a foreign English card name with the placeholder and keeps the drawn card", () => {
    const out = redactForeignCardNames("The Tower ngược, còn The Star xuôi.", deck, star);
    expect(out).toBe(`${FOREIGN_CARD_PLACEHOLDER} ngược, còn The Star xuôi.`);
    expect(FOREIGN_CARD_PLACEHOLDER).toBe("một lá bài khác");
  });

  it("matches English names case-insensitively, across extra whitespace, as whole names only", () => {
    expect(redactForeignCardNames("THE MOON và the  moon\nvà The\tMoon", deck, star)).toBe(
      "một lá bài khác và một lá bài khác\nvà một lá bài khác",
    );
    // Không phải tên lá trọn vẹn: giữ nguyên.
    expect(redactForeignCardNames("TheTower, Towering, The Moonlight, deaths", deck, star)).toBe(
      "TheTower, Towering, The Moonlight, deaths",
    );
  });

  it("prefers the longest name (The Hanged Man) and also redacts the multi-word form without 'The'", () => {
    expect(redactForeignCardNames("The Hanged Man rồi Hanged Man, High Priestess", deck, star)).toBe(
      "một lá bài khác rồi một lá bài khác, một lá bài khác",
    );
    // Dạng bỏ 'The' chỉ một chữ (Tower, Moon…) dễ trùng từ thường: không che.
    expect(redactForeignCardNames("Tower Moon Sun", deck, star)).toBe("Tower Moon Sun");
  });

  it("redacts all 77 foreign English names and none of the drawn one", () => {
    for (const card of deck) {
      const own = card.nameEn === "The Star";
      const out = redactForeignCardNames(`x ${card.nameEn} y`, deck, star);
      expect(out, card.nameEn).toBe(own ? `x ${card.nameEn} y` : `x ${FOREIGN_CARD_PLACEHOLDER} y`);
    }
  });

  it("turns 'lá <English name>' into 'lá bài khác' instead of 'lá một lá bài khác'", () => {
    expect(redactForeignCardNames("Còn lá The Tower? Lá the moon thì sao?", deck, star)).toBe(
      "Còn lá bài khác? Lá bài khác thì sao?",
    );
  });

  it("redacts Vietnamese card names only after the word 'lá', keeping the drawn card", () => {
    expect(redactForeignCardNames("lá Tòa Tháp, Lá mặt trăng, lá Ngôi Sao", deck, star)).toBe(
      "lá bài khác, Lá bài khác, lá Ngôi Sao",
    );
    // Không có 'lá' đứng trước: cụm thường như "thế giới", "công lý" giữ nguyên.
    expect(redactForeignCardNames("Thế Giới rộng lớn, công lý, Tòa Tháp", deck, star)).toBe(
      "Thế Giới rộng lớn, công lý, Tòa Tháp",
    );
  });

  it("does not cut a drawn Vietnamese name that starts with a foreign one (Hoàng Hậu Cốc vs Hoàng Hậu)", () => {
    const queenOfCups = [{ nameEn: "Queen of Cups", nameVi: "Hoàng Hậu Cốc" }];
    expect(redactForeignCardNames("lá Hoàng Hậu Cốc và lá Hoàng Hậu", deck, queenOfCups)).toBe(
      "lá Hoàng Hậu Cốc và lá bài khác",
    );
  });

  it("normalises decomposed (NFD) Vietnamese text before matching", () => {
    expect(redactForeignCardNames("lá Tòa Tháp".normalize("NFD"), deck, star)).toBe("lá bài khác");
  });

  // Review fix 2026-12-23: bộ phát hiện lá lạ của output-validator nay bắt cả tên tiếng Việt; bộ che history
  // giữ nguyên quy tắc "chỉ sau chữ lá" (câu hỏi người dùng ở đầu câu như "Thế Giới…" không bị che).
  it("history redaction still leaves Vietnamese names without 'lá' untouched", () => {
    expect(redactForeignCardNames("Tòa Tháp, Sức Mạnh và Hoàng Hậu Gậy", deck, star)).toBe("Tòa Tháp, Sức Mạnh và Hoàng Hậu Gậy");
  });

  it("createHistoryRedactor builds the matcher once and is reusable", () => {
    const redact = createHistoryRedactor(deck, star);
    expect(redact("The Tower")).toBe(FOREIGN_CARD_PLACEHOLDER);
    expect(redact("The Star")).toBe("The Star");
    expect(redact("")).toBe("");
  });
});

// Implements: FR-READ-008 — review fix 2026-12-23 (R2): bộ phát hiện lá lạ cho output-validator bắt cả tên tiếng
// Việt của 78 lá (lấy từ catalog), phân biệt hoa thường theo đúng dạng Title Case của tên, NFC, ranh giới từ.
describe("foreign card detector (Vietnamese names)", () => {
  const byEn = (nameEn: string) => deck.find((c) => c.nameEn === nameEn)!;
  const detect = (text: string, drawnEn: string[]) =>
    createForeignCardDetector(deck, drawnEn.map((n) => ({ nameEn: n })))(text);

  it("flags every Vietnamese name of a card that was not drawn, and none of the drawn one", () => {
    for (const card of deck) {
      const own = card.nameEn === "The Star";
      expect(detect(`Bạn thấy ${card.nameVi} ở đây.`, ["The Star"]), card.nameVi).toBe(!own);
    }
  });

  it("matches the exact Title Case only: lowercase or sentence-case phrases are ordinary words", () => {
    expect(detect("Tòa Tháp sắp đổ.", ["The Star"])).toBe(true);
    for (const text of [
      "sức mạnh nội tâm của bạn",
      "Sức mạnh nội tâm là điểm tựa.",
      "Thế giới đang đổi.",
      "tòa tháp cũ",
      "TÒA THÁP", // không phải dạng tên
    ]) {
      expect(detect(text, ["The Star"]), text).toBe(false);
    }
  });

  it("normalises NFD text, lets whitespace stretch, and requires whole words", () => {
    expect(detect("Tòa Tháp".normalize("NFD"), ["The Star"])).toBe(true);
    expect(detect("Tòa\n  Tháp", ["The Star"])).toBe(true);
    expect(detect("Tòa Thápx và xTòa Tháp", ["The Star"])).toBe(false);
  });

  it("handles overlapping names: a drawn Hoàng Hậu Gậy is not read as a foreign Hoàng Hậu, and vice versa", () => {
    expect(byEn("Queen of Wands").nameVi).toBe("Hoàng Hậu Gậy");
    expect(byEn("The Empress").nameVi).toBe("Hoàng Hậu");
    // Rút Hoàng Hậu Gậy: tên đầy đủ (kể cả viết khác hoa thường ở chữ cuối) không bị cắt thành The Empress.
    expect(detect("Hoàng Hậu Gậy cho thấy sự tự tin.", ["Queen of Wands"])).toBe(false);
    expect(detect("Hoàng Hậu gậy cho thấy sự tự tin.", ["Queen of Wands"])).toBe(false);
    expect(detect("Hoàng Hậu đứng một mình.", ["Queen of Wands"])).toBe(true);
    // Rút The Empress: Hoàng Hậu là của mình, Hoàng Hậu Gậy / Hoàng Hậu Cốc là lá khác.
    expect(detect("Hoàng Hậu nuôi dưỡng.", ["The Empress"])).toBe(false);
    expect(detect("Hoàng Hậu Gậy rực lửa.", ["The Empress"])).toBe(true);
    expect(detect("Hoàng Hậu Cốc dịu dàng.", ["The Empress"])).toBe(true);
  });

  it("uses the drawn card's own nameVi when given (snapshot), besides the catalog name", () => {
    const detector = createForeignCardDetector(deck, [{ nameEn: "The Star", nameVi: "Ngôi Sao" }]);
    expect(detector("Ngôi Sao soi đường.")).toBe(false);
    expect(detector("Mặt Trăng mờ ảo.")).toBe(true);
  });

  it("keeps the English rules unchanged", () => {
    expect(detect("The Tower", ["The Star"])).toBe(true);
    expect(detect("the tower", ["The Star"])).toBe(true);
    expect(detect("death và strength là từ thường", ["The Star"])).toBe(false);
    expect(detect("The Star", ["The Star"])).toBe(false);
  });
});
