// Implements: FR-READ-005, FR-READ-006
// Che tên lá của reading khác trong history trước khi vào <previous_context> (review M3, R2).
import { describe, expect, it } from "vitest";
import {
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

  it("createHistoryRedactor builds the matcher once and is reusable", () => {
    const redact = createHistoryRedactor(deck, star);
    expect(redact("The Tower")).toBe(FOREIGN_CARD_PLACEHOLDER);
    expect(redact("The Star")).toBe("The Star");
    expect(redact("")).toBe("");
  });
});
