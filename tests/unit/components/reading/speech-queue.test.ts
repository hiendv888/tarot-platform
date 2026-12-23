// Implements: FR-UI-016 — hàng đợi đọc to: tách luận giải thành đoạn ≤ 200 ký tự theo câu, giữ thứ tự (tiêu đề phần
// rồi nội dung), không đoạn rỗng; chọn giọng vi-VN có sẵn trên máy; phát hiện trình duyệt có Web Speech API.
import { describe, expect, it } from "vitest";
import {
  SPEECH_CHUNK_MAX_CHARS,
  buildSpeechQueue,
  isSpeechSynthesisSupported,
  pickVietnameseVoice,
  type VoiceLike,
} from "@/components/reading/speech-queue";

const words = (s: string) => s.split(" ").filter(Boolean);

describe("buildSpeechQueue: order and normalization", () => {
  it("reads each section's title, then its text, in the order given", () => {
    expect(
      buildSpeechQueue([
        { title: "Tóm tắt", text: "Bạn đang đứng trước một ngã rẽ." },
        { title: "Lời khuyên", text: "Hãy kiên nhẫn với chính mình." },
      ]),
    ).toEqual(["Tóm tắt", "Bạn đang đứng trước một ngã rẽ.", "Lời khuyên", "Hãy kiên nhẫn với chính mình."]);
  });

  it("reads a section without a title as text only", () => {
    expect(buildSpeechQueue([{ text: "Một ngày mới." }, { title: "", text: "Lá thứ hai." }])).toEqual([
      "Một ngày mới.",
      "Lá thứ hai.",
    ]);
  });

  it("collapses tabs, non-breaking and repeated spaces, trims, and composes decomposed Vietnamese (NFC)", () => {
    const decomposed = "Tiê\u0300m na\u0306ng"; // "Tiềm năng" với dấu tách rời (NFD một phần)
    expect(buildSpeechQueue([{ title: "  Tổng\tquan ", text: `  Một   ngày\u00a0mới.  ${decomposed}.  ` }])).toEqual([
      "Tổng quan",
      "Một ngày mới. Tiềm năng.",
    ]);
  });

  it("treats line breaks as hard boundaries so list lines without punctuation are not run together", () => {
    expect(buildSpeechQueue([{ text: "Cơ hội mới\nMột mối quan hệ\r\n\r\nThăng tiến" }])).toEqual([
      "Cơ hội mới",
      "Một mối quan hệ",
      "Thăng tiến",
    ]);
  });
});

describe("buildSpeechQueue: sentence splitting and limits", () => {
  it("uses 200 characters as the default limit (browser utterance limit)", () => {
    expect(SPEECH_CHUNK_MAX_CHARS).toBe(200);
    const sentence = "Đây là một câu luận giải có độ dài vừa phải để thử giới hạn mặc định.";
    const chunks = buildSpeechQueue([{ text: Array.from({ length: 12 }, () => sentence).join(" ") }]);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(200);
      expect(chunk.endsWith(".")).toBe(true);
    }
  });

  it("packs short sentences together but only breaks at sentence ends (. ! ? …)", () => {
    const text = "Câu một ngắn. Câu hai cũng ngắn! Câu ba có hỏi? Câu bốn kết thúc… Câu năm.";
    expect(buildSpeechQueue([{ text }], 30)).toEqual([
      "Câu một ngắn.",
      "Câu hai cũng ngắn!",
      "Câu ba có hỏi?",
      "Câu bốn kết thúc… Câu năm.",
    ]);
    expect(buildSpeechQueue([{ text }])).toEqual([text]);
  });

  it("keeps closing quotes and brackets with their sentence and never splits a decimal number", () => {
    const text = 'Lá bài nói: "Hãy đi." (Đây là gợi ý.) Xác suất 3.5 lần.';
    expect(buildSpeechQueue([{ text }], 25)).toEqual(['Lá bài nói: "Hãy đi."', "(Đây là gợi ý.)", "Xác suất 3.5 lần."]);
  });

  it("splits a sentence longer than the limit at commas, semicolons and colons first", () => {
    const text = "Phần một của câu, phần hai của câu; phần ba của câu: phần bốn kết thúc.";
    expect(buildSpeechQueue([{ text }], 20)).toEqual([
      "Phần một của câu,",
      "phần hai của câu;",
      "phần ba của câu:",
      "phần bốn kết thúc.",
    ]);
  });

  it("then splits at spaces when a clause is still too long", () => {
    expect(buildSpeechQueue([{ text: "một hai ba bốn năm sáu bảy tám chín mười" }], 12)).toEqual([
      "một hai ba",
      "bốn năm sáu",
      "bảy tám chín",
      "mười",
    ]);
  });

  it("hard-cuts a single token longer than the limit without losing characters", () => {
    expect(buildSpeechQueue([{ text: "a".repeat(25) }], 10)).toEqual(["a".repeat(10), "a".repeat(10), "a".repeat(5)]);
  });

  it("also enforces the limit on titles", () => {
    const chunks = buildSpeechQueue([{ title: "Tiêu đề rất dài của phần này", text: "Nội dung." }], 12);
    expect(chunks.every((c) => c.length <= 12)).toBe(true);
    expect(chunks.at(-1)).toBe("Nội dung.");
    expect(chunks.slice(0, -1).join(" ")).toBe("Tiêu đề rất dài của phần này");
  });

  it("never yields empty or untrimmed chunks, never exceeds the limit, and keeps every word in order", () => {
    const text =
      "Lá Mặt Trời xuôi gợi ý niềm vui, sự rõ ràng và sức sống; bạn có thể tự tin hơn trong công việc. " +
      "Tuy vậy, lá Tháp ngược nhắc rằng thay đổi đang đến dần dần… Bạn đã sẵn sàng chưa? " +
      "Hãy giữ nhịp, đừng vội vàng! Kết quả phụ thuộc vào lựa chọn hằng ngày của bạn.";
    for (const max of [8, 15, 40, 80, 200]) {
      const chunks = buildSpeechQueue([{ title: "Tổng quan", text }], max);
      for (const chunk of chunks) {
        expect(chunk.length, `max=${max} chunk="${chunk}"`).toBeGreaterThan(0);
        expect(chunk.length, `max=${max} chunk="${chunk}"`).toBeLessThanOrEqual(max);
        expect(chunk).toBe(chunk.trim());
      }
      expect(words(chunks.join(" ")), `max=${max}`).toEqual(words(`Tổng quan ${text}`));
    }
  });
});

describe("buildSpeechQueue: empty input", () => {
  it("returns an empty queue when there is nothing to read", () => {
    expect(buildSpeechQueue([])).toEqual([]);
    expect(buildSpeechQueue([{ text: "" }, { title: "   ", text: " \n\t " }])).toEqual([]);
  });

  it("skips a section whose text is empty instead of reading a lone heading", () => {
    expect(buildSpeechQueue([{ title: "Lời khuyên", text: "   " }, { title: "Tổng quan", text: "Ổn định." }])).toEqual([
      "Tổng quan",
      "Ổn định.",
    ]);
  });

  it("rejects a limit below one character", () => {
    expect(() => buildSpeechQueue([{ text: "Một." }], 0)).toThrow(RangeError);
    expect(() => buildSpeechQueue([{ text: "Một." }], Number.NaN)).toThrow(RangeError);
  });
});

describe("pickVietnameseVoice", () => {
  const voice = (lang: string, extra: Partial<VoiceLike> = {}): VoiceLike => ({ lang, name: `${lang}-voice`, ...extra });

  it("prefers an exact vi-VN voice over other Vietnamese voices regardless of list order", () => {
    const vi = voice("vi");
    const viVN = voice("vi-VN");
    expect(pickVietnameseVoice([voice("en-US"), vi, viVN])).toBe(viVN);
    expect(pickVietnameseVoice([viVN, vi])).toBe(viVN);
  });

  it("accepts any voice whose language is Vietnamese (vi, vi_VN on Android, any case)", () => {
    const plain = voice("vi");
    expect(pickVietnameseVoice([voice("en-GB"), plain])).toBe(plain);
    const android = voice("vi_VN");
    expect(pickVietnameseVoice([plain, android])).toBe(android);
    const upper = voice("VI-vn");
    expect(pickVietnameseVoice([plain, upper])).toBe(upper);
  });

  it("ignores other languages whose code merely starts with 'vi' (vic, vig) and returns null without Vietnamese", () => {
    expect(pickVietnameseVoice([voice("en-US"), voice("fr-FR"), voice("vic"), voice("vig-NG")])).toBeNull();
    expect(pickVietnameseVoice([])).toBeNull();
    expect(pickVietnameseVoice(undefined)).toBeNull();
  });

  it("keeps the first voice among equally good ones", () => {
    const first = voice("vi-VN", { name: "a" });
    const second = voice("vi-VN", { name: "b" });
    expect(pickVietnameseVoice([first, second])).toBe(first);
  });

  it("never picks an online voice (localService=false sends the text to the vendor's server)", () => {
    const online = voice("vi-VN", { localService: false });
    const local = voice("vi", { localService: true });
    expect(pickVietnameseVoice([online, local])).toBe(local);
    expect(pickVietnameseVoice([online])).toBeNull();
  });
});

describe("isSpeechSynthesisSupported", () => {
  class Utterance {}

  it("is false on the server and in browsers without the Web Speech API", () => {
    expect(isSpeechSynthesisSupported(undefined)).toBe(false);
    expect(isSpeechSynthesisSupported(null)).toBe(false);
    expect(isSpeechSynthesisSupported({})).toBe(false);
    expect(isSpeechSynthesisSupported({ speechSynthesis: {} })).toBe(false);
    expect(isSpeechSynthesisSupported({ SpeechSynthesisUtterance: Utterance })).toBe(false);
    expect(isSpeechSynthesisSupported({ speechSynthesis: null, SpeechSynthesisUtterance: Utterance })).toBe(false);
  });

  it("is true when both speechSynthesis and SpeechSynthesisUtterance exist", () => {
    expect(isSpeechSynthesisSupported({ speechSynthesis: {}, SpeechSynthesisUtterance: Utterance })).toBe(true);
  });
});
