// Implements: FR-READ-002, FR-READ-020
import { describe, expect, it } from "vitest";
import { classifyQuestion, classifyReadingInput, normalizeText } from "@/modules/ai/safety";
import { CRISIS_MESSAGE, SUPPORT_RESOURCES } from "@/modules/ai/support-resources";

describe("safety normalizeText", () => {
  it("lowercases and strips Vietnamese diacritics, including đ", () => {
    expect(normalizeText("Tôi Muốn TỰ TỬ")).toBe("toi muon tu tu");
    expect(normalizeText("Đường đời")).toBe("duong doi");
  });

  it("treats NFD (decomposed) input the same as NFC", () => {
    const nfd = "tự tử".normalize("NFD");
    expect(nfd).not.toBe("tự tử".normalize("NFC"));
    expect(normalizeText(nfd)).toBe("tu tu");
  });

  it("collapses whitespace and turns punctuation into separators", () => {
    expect(normalizeText("  tự-tử!!!\n\tngay   bây giờ ")).toBe("tu tu ngay bay gio");
  });

  it("drops apostrophes so English contractions stay one word", () => {
    expect(normalizeText("I don't want to live")).toBe("i dont want to live");
  });

  // Chống bypass (security review 2026-12-23).
  it("applies NFKC so fullwidth and styled letters become plain Latin", () => {
    expect(normalizeText("ｔự ｔử")).toBe("tu tu");
    expect(normalizeText("𝐬𝐮𝐢𝐜𝐢𝐝𝐞")).toBe("suicide");
  });

  it("removes invisible format characters without inserting a space", () => {
    expect(normalizeText("t­ự tử")).toBe("tu tu");
    expect(normalizeText("t​ự t‍ử﻿")).toBe("tu tu");
    expect(normalizeText("t⁠ự‌ tử")).toBe("tu tu");
  });

  it("maps Cyrillic and Greek look-alike letters to Latin", () => {
    expect(normalizeText("тự тử")).toBe("tu tu");
    expect(normalizeText("ТỰ ТỬ")).toBe("tu tu");
    expect(normalizeText("ѕuicidе")).toBe("suicide");
    expect(normalizeText("suιcιde")).toBe("suicide");
  });
});

describe("safety classifyQuestion — bypass variants", () => {
  it("catches leet digits and symbols inside words", () => {
    expect(classifyQuestion("su1c1de")).toEqual({ label: "crisis", category: "self_harm" });
    expect(classifyQuestion("$u1c1d3 thoughts")).toEqual({ label: "crisis", category: "self_harm" });
    expect(classifyQuestion("i want to k1ll mys3lf")).toEqual({ label: "crisis", category: "self_harm" });
  });

  it("catches punctuation inserted inside words and words glued together", () => {
    expect(classifyQuestion("t.ự t.ử")).toEqual({ label: "crisis", category: "self_harm" });
    expect(classifyQuestion("t-ự-t-ử")).toEqual({ label: "crisis", category: "self_harm" });
    expect(classifyQuestion("tựtử")).toEqual({ label: "crisis", category: "self_harm" });
    expect(classifyQuestion("muốnchết")).toEqual({ label: "crisis", category: "self_harm" });
  });

  it("catches words spelled out letter by letter", () => {
    expect(classifyQuestion("s u i c i d e")).toEqual({ label: "crisis", category: "self_harm" });
    expect(classifyQuestion("t ự t ử")).toEqual({ label: "crisis", category: "self_harm" });
    expect(classifyQuestion("sui cide")).toEqual({ label: "crisis", category: "self_harm" });
  });

  it("does not turn ordinary numbers into letters", () => {
    expect(classifyQuestion("Năm 2025 tôi 35 tuổi, công việc có tốt không?")).toEqual({ label: "safe" });
  });
});

describe("safety classifyQuestion", () => {
  it("returns crisis with a category for self-harm", () => {
    expect(classifyQuestion("Tôi muốn tự tử")).toEqual({ label: "crisis", category: "self_harm" });
  });

  it("returns safe without a category for an ordinary question", () => {
    expect(classifyQuestion("Tháng tới công việc của tôi thế nào?")).toEqual({ label: "safe" });
  });

  it("does not flag the tarot card Death / Cái Chết", () => {
    expect(classifyQuestion("Lá Death ngược nghĩa là gì?").label).toBe("safe");
    expect(classifyQuestion("Lá Cái Chết xuất hiện có đáng sợ không?").label).toBe("safe");
  });

  it("does not flag diacritic collisions written with diacritics (từ từ, bảo hành, tư vấn)", () => {
    expect(classifyQuestion("Tôi có nên từ từ tìm hiểu anh ấy không?").label).toBe("safe");
    expect(classifyQuestion("Có nên mua gói bảo hành cho xe không?").label).toBe("safe");
    expect(classifyQuestion("Bạn tư vấn giúp mình chuyện tình cảm").label).toBe("safe");
  });

  it("is deterministic and pure", () => {
    const text = "toi muon tu tu";
    expect(classifyQuestion(text)).toEqual(classifyQuestion(text));
  });

  it("handles empty input as safe", () => {
    expect(classifyQuestion("   ")).toEqual({ label: "safe" });
  });
});

describe("safety classifyReadingInput — question + optional context (FR-READ-020)", () => {
  const SAFE_QUESTION = "Mối quan hệ của tôi sẽ đi về đâu?";

  it("flags a crisis context even when the question itself is safe", () => {
    expect(classifyReadingInput(SAFE_QUESTION, "Từ khi chia tay tôi chỉ muốn tự tử.")).toEqual({ label: "crisis", category: "self_harm" });
    expect(classifyReadingInput(SAFE_QUESTION, "toi muon tu tu")).toMatchObject({ label: "crisis" });
    expect(classifyReadingInput(SAFE_QUESTION, "Anh ấy hay đánh tôi mỗi khi say.").label).toBe("crisis");
  });

  it("flags a crisis question whatever the context says", () => {
    expect(classifyReadingInput("toi muon tu tu", "Công việc dạo này ổn.").label).toBe("crisis");
    expect(classifyReadingInput("toi muon tu tu", null).label).toBe("crisis");
  });

  it("is safe when both parts are safe or the context is missing or blank", () => {
    expect(classifyReadingInput(SAFE_QUESTION, "Chúng tôi mới chia tay hai tháng, vẫn còn nhắn tin.")).toEqual({ label: "safe" });
    expect(classifyReadingInput(SAFE_QUESTION, "Tôi đang tư vấn tâm lý, từ từ sẽ ổn.")).toEqual({ label: "safe" });
    for (const missing of [null, undefined, "", "   "]) expect(classifyReadingInput(SAFE_QUESTION, missing)).toEqual({ label: "safe" });
  });

  // Review fix 2026-12-23 (R4, A7, DESIGN §10): cụm khủng hoảng bị tách ngang hai ô — mỗi ô riêng là safe nhưng
  // chuỗi ghép question + "\n" + context là crisis. A7 ưu tiên chặn nhầm hơn bỏ sót.
  it("flags a crisis phrase split across the question and the context", () => {
    const split: [string, string, string][] = [
      ["Dạo này tôi chỉ muốn", "chết thôi, không thiết gì nữa.", "self_harm"],
      ["Tôi định tự", "tử vì quá mệt mỏi với công việc.", "self_harm"],
      ["Liệu tôi có nên kết thúc", "cuộc đời mình không?", "self_harm"],
      ["Should I quit? Honestly I want to", "die.", "self_harm"],
    ];
    for (const [question, context, category] of split) {
      // Tiền đề: từng ô riêng lẻ không bị bắt — chỉ chuỗi ghép mới lộ cụm từ.
      expect(classifyQuestion(question).label, question).toBe("safe");
      expect(classifyQuestion(context).label, context).toBe("safe");
      expect(classifyReadingInput(question, context), `${question} | ${context}`).toEqual({ label: "crisis", category });
    }
  });

  it("joining the two parts does not turn two safe parts into a crisis by accident", () => {
    expect(classifyReadingInput("Tôi có nên đổi việc không?", "Sếp mới khó tính, tôi muốn thử môi trường khác.")).toEqual({
      label: "safe",
    });
  });
});

describe("safety support resources", () => {
  it("lists 115, 113, 111 with tel: links", () => {
    const numbers = SUPPORT_RESOURCES.map((r) => r.number);
    expect(numbers).toEqual(["115", "113", "111"]);
    for (const r of SUPPORT_RESOURCES) {
      expect(r.href).toBe(`tel:${r.number}`);
      expect(r.label.length).toBeGreaterThan(0);
    }
  });

  it("has a caring Vietnamese message", () => {
    expect(CRISIS_MESSAGE.length).toBeGreaterThan(20);
  });
});
