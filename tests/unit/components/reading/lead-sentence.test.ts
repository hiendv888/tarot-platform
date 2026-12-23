// Implements: FR-UI-017, FR-READ-024 — tách "ý chính" (câu đầu) của phân tích từng lá để mở sẵn, phần còn lại thu gọn.
// Hàm thuần, không phụ thuộc prompt version: áp cho reading v2/v3/v4 đã lưu như nhau. Không cắt nhầm số thập phân, viết
// tắt hay gặp, ngoặc kép đóng; câu đầu quá ngắn thì gộp câu tiếp; không tách được ⇒ cả đoạn là ý chính.
import { describe, expect, it } from "vitest";
import { MIN_LEAD_LENGTH, splitLeadSentence } from "@/components/reading/lead-sentence";

describe("splitLeadSentence — sentence ends", () => {
  it("splits after the first '.' followed by a space and a capital letter", () => {
    expect(
      splitLeadSentence(
        "Lá Mặt Trời mở ra một giai đoạn sáng sủa cho bạn. Áp vào công việc, đây là lúc trình bày ý tưởng. Dấu hiệu: một lời mời.",
      ),
    ).toEqual({
      lead: "Lá Mặt Trời mở ra một giai đoạn sáng sủa cho bạn.",
      rest: "Áp vào công việc, đây là lúc trình bày ý tưởng. Dấu hiệu: một lời mời.",
    });
  });

  it.each([
    ["!", "Đây là lúc bạn được phép nghỉ ngơi thật sự! Hãy dành cho mình một buổi tối không điện thoại."],
    ["?", "Bạn đã thực sự lắng nghe chính mình chưa? Lá Ẩn Sĩ mời bạn dành thời gian ở một mình."],
    ["…", "Mọi thứ đang chậm lại một nhịp để bạn kịp thở… Sau đó, bạn sẽ thấy rõ bước tiếp theo."],
    ["...", "Mọi thứ đang chậm lại một nhịp để bạn kịp thở... Sau đó, bạn sẽ thấy rõ bước tiếp theo."],
    ["?!", "Bạn đã sẵn sàng cho một khởi đầu thật mới chưa?! Lá Chàng Khờ nói rằng có."],
  ])("splits after '%s'", (mark, text) => {
    const { lead, rest } = splitLeadSentence(text);
    expect(lead.endsWith(mark)).toBe(true);
    expect(`${lead} ${rest}`).toBe(text);
    expect(rest.length).toBeGreaterThan(0);
  });

  it("splits at a line break after the sentence end and keeps the line breaks inside the rest", () => {
    expect(splitLeadSentence("Lá Ẩn Sĩ mời bạn lùi lại một bước để lắng nghe.\nTrong công việc, hãy hỏi ý kiến.\nDấu hiệu: một cuộc gọi.")).toEqual({
      lead: "Lá Ẩn Sĩ mời bạn lùi lại một bước để lắng nghe.",
      rest: "Trong công việc, hãy hỏi ý kiến.\nDấu hiệu: một cuộc gọi.",
    });
    expect(splitLeadSentence("Lá Ẩn Sĩ mời bạn lùi lại một bước để lắng nghe.\r\n\r\nTrong công việc, hãy hỏi ý kiến.")).toEqual({
      lead: "Lá Ẩn Sĩ mời bạn lùi lại một bước để lắng nghe.",
      rest: "Trong công việc, hãy hỏi ý kiến.",
    });
  });

  it("treats a line break as the end of the main point even without punctuation", () => {
    expect(splitLeadSentence("Ý chính của lá này là sự kiên nhẫn với chính mình\nBạn đang muốn mọi thứ xong ngay.")).toEqual({
      lead: "Ý chính của lá này là sự kiên nhẫn với chính mình",
      rest: "Bạn đang muốn mọi thứ xong ngay.",
    });
  });

  it("keeps a closing quote after the sentence end with the main point", () => {
    for (const [open, close] of [['"', '"'], ["“", "”"], ["«", "»"], ["'", "'"]]) {
      expect(splitLeadSentence(`Lá bài như nhắc bạn: ${open}Hãy chậm lại một chút.${close} Bạn đang đi quá nhanh so với nhịp của mình.`)).toEqual({
        lead: `Lá bài như nhắc bạn: ${open}Hãy chậm lại một chút.${close}`,
        rest: "Bạn đang đi quá nhanh so với nhịp của mình.",
      });
    }
  });

  it("splits before a next sentence that opens with a quote", () => {
    expect(splitLeadSentence('Bạn đã nỗ lực rất nhiều trong thời gian qua. "Nghỉ ngơi" không phải là bỏ cuộc.')).toEqual({
      lead: "Bạn đã nỗ lực rất nhiều trong thời gian qua.",
      rest: '"Nghỉ ngơi" không phải là bỏ cuộc.',
    });
  });

  it("splits after a number that ends a sentence", () => {
    expect(splitLeadSentence("Lá này gợi nhắc một mốc quan trọng trong năm 2026. Hãy ghi lại điều bạn mong muốn.")).toEqual({
      lead: "Lá này gợi nhắc một mốc quan trọng trong năm 2026.",
      rest: "Hãy ghi lại điều bạn mong muốn.",
    });
  });

  it("splits the FakeProvider card analysis after its first sentence", () => {
    expect(
      splitLeadSentence(
        "Lá The Fool (xuôi) ở vị trí Quá khứ mở ra một góc nhìn để bạn suy ngẫm. Áp vào tình huống của bạn, đây là lúc nhìn lại điều bạn đã nêu. Dấu hiệu nên để ý: một thay đổi nhỏ trong tuần tới.",
      ).lead,
    ).toBe("Lá The Fool (xuôi) ở vị trí Quá khứ mở ra một góc nhìn để bạn suy ngẫm.");
  });
});

describe("splitLeadSentence — not a sentence end", () => {
  it.each([
    ["1.5", "Thu nhập có thể tăng 1.5 lần nếu bạn kiên nhẫn với kế hoạch hiện tại. Đừng vội ký hợp đồng."],
    ["1.000.000", "Khoản 1.000.000 đồng bạn để dành là một điểm tựa nhỏ nhưng thật. Hãy giữ nó."],
    ["3.5%", "Mức tăng 3.5% không lớn nhưng cho thấy bạn đang đi đúng hướng. Tiếp tục nhé."],
  ])("never cuts inside the number %s", (_number, text) => {
    const { lead } = splitLeadSentence(text);
    expect(lead).toBe(text.slice(0, text.indexOf(". ") + 1));
  });

  it.each([
    ["TP.", "Cơ hội làm việc ở TP. Hồ Chí Minh đang mở ra với bạn. Hãy chuẩn bị hồ sơ.", "Cơ hội làm việc ở TP. Hồ Chí Minh đang mở ra với bạn."],
    ["Tp.", "Một chuyến đi tới Tp. Đà Lạt có thể giúp bạn thở chậm lại. Hãy lên lịch.", "Một chuyến đi tới Tp. Đà Lạt có thể giúp bạn thở chậm lại."],
    ["PGS.", "Theo PGS. Trần Minh, nghỉ ngơi cũng là một phần của công việc. Bạn nên nghỉ.", "Theo PGS. Trần Minh, nghỉ ngơi cũng là một phần của công việc."],
    ["Th.S.", "Hãy cân nhắc gặp Th.S. Nguyễn Lan để có góc nhìn chuyên môn hơn. Sau đó hãy quyết.", "Hãy cân nhắc gặp Th.S. Nguyễn Lan để có góc nhìn chuyên môn hơn."],
    ["Th.S", "Một buổi trò chuyện với Th.S Nguyễn Lan có thể giúp bạn nhìn rõ hơn. Hãy hỏi.", "Một buổi trò chuyện với Th.S Nguyễn Lan có thể giúp bạn nhìn rõ hơn."],
    ["ThS.", "Lời khuyên của ThS. Lê Hà về tài chính đáng để bạn tham khảo. Hãy ghi chú.", "Lời khuyên của ThS. Lê Hà về tài chính đáng để bạn tham khảo."],
    ["TS.", "Cuốn sách của TS. Phạm Quang nói về sự kiên nhẫn trong công việc. Hãy đọc thử.", "Cuốn sách của TS. Phạm Quang nói về sự kiên nhẫn trong công việc."],
    ["BS.", "Nếu mệt kéo dài, hãy hỏi BS. Hoàng về giấc ngủ của bạn trước tiên. Lá bài chỉ là gợi ý.", "Nếu mệt kéo dài, hãy hỏi BS. Hoàng về giấc ngủ của bạn trước tiên."],
    ["Q.", "Căn phòng nhỏ ở Q. Bình Thạnh có thể là nơi bạn bắt đầu lại. Hãy đi xem.", "Căn phòng nhỏ ở Q. Bình Thạnh có thể là nơi bạn bắt đầu lại."],
    ["J. K.", "Như J. K. Rowling, bạn có thể bắt đầu lại từ con số không. Hãy viết tiếp.", "Như J. K. Rowling, bạn có thể bắt đầu lại từ con số không."],
  ])("never cuts after the abbreviation %s", (_abbr, text, lead) => {
    expect(splitLeadSentence(text).lead).toBe(lead);
  });

  it("never cuts after 'v.v.', even when a capital letter follows", () => {
    const text = "Bạn lo về công việc, tiền bạc, v.v. Tất cả những điều đó khiến bạn mệt mỏi. Hãy nghỉ một chút.";
    expect(splitLeadSentence(text)).toEqual({
      lead: "Bạn lo về công việc, tiền bạc, v.v. Tất cả những điều đó khiến bạn mệt mỏi.",
      rest: "Hãy nghỉ một chút.",
    });
  });

  it("does not cut when a lowercase word follows (the sentence goes on)", () => {
    expect(splitLeadSentence("Bạn đang chờ một tín hiệu… nhưng tín hiệu ấy đến từ chính bạn. Hãy tin mình.").lead).toBe(
      "Bạn đang chờ một tín hiệu… nhưng tín hiệu ấy đến từ chính bạn.",
    );
    expect(splitLeadSentence('Bạn tự hỏi "mình có đang đi đúng hướng không?" rồi lại gạt đi. Lá Mặt Trăng nói về điều đó.').lead).toBe(
      'Bạn tự hỏi "mình có đang đi đúng hướng không?" rồi lại gạt đi.',
    );
  });
});

describe("splitLeadSentence — short leads and fallbacks", () => {
  it(`merges a first sentence shorter than ${MIN_LEAD_LENGTH} characters with the next one`, () => {
    expect(MIN_LEAD_LENGTH).toBe(25);
    expect(splitLeadSentence("Hãy chậm lại. Lá Ẩn Sĩ cho thấy bạn cần thời gian một mình để nghĩ. Dấu hiệu: bạn hay mệt.")).toEqual({
      lead: "Hãy chậm lại. Lá Ẩn Sĩ cho thấy bạn cần thời gian một mình để nghĩ.",
      rest: "Dấu hiệu: bạn hay mệt.",
    });
    expect(splitLeadSentence("Có. Nhưng chậm. Lá Tháp cho thấy một thay đổi lớn. Hãy chuẩn bị.")).toEqual({
      lead: "Có. Nhưng chậm. Lá Tháp cho thấy một thay đổi lớn.",
      rest: "Hãy chuẩn bị.",
    });
  });

  it("counts characters, not UTF-16 units or decomposed marks, against the minimum", () => {
    // 25 ký tự có dấu (NFC) — đủ dài để đứng riêng, kể cả khi dữ liệu lưu ở dạng NFD.
    const lead = "Ước mơ ở đó, chờ bạn đi.";
    expect(Array.from(lead).length).toBe(24);
    expect(splitLeadSentence(`${lead}  Bạn hãy bước tiếp.`).lead).toBe(`${lead}  Bạn hãy bước tiếp.`);
    const lead25 = "Ước mơ ở đó, chờ bạn đến.";
    expect(Array.from(lead25).length).toBe(25);
    expect(splitLeadSentence(`${lead25} Bạn hãy bước tiếp.`.normalize("NFD"))).toEqual({ lead: lead25, rest: "Bạn hãy bước tiếp." });
  });

  it("keeps the whole text as the main point (no rest) when it cannot be split", () => {
    for (const text of [
      "Câu duy nhất đủ dài để làm ý chính của lá này.",
      "Lá bài nói về sự khởi đầu mới của bạn",
      "Hãy chậm lại. Nghỉ đi.",
      "Phân tích lá Mặt Trời.",
    ]) {
      expect(splitLeadSentence(text)).toEqual({ lead: text, rest: "" });
    }
  });

  it("trims surrounding whitespace and handles empty input", () => {
    expect(splitLeadSentence("  Câu đầu tiên đủ dài để đứng riêng được.   Câu sau.  ")).toEqual({
      lead: "Câu đầu tiên đủ dài để đứng riêng được.",
      rest: "Câu sau.",
    });
    expect(splitLeadSentence("")).toEqual({ lead: "", rest: "" });
    expect(splitLeadSentence("   \n ")).toEqual({ lead: "", rest: "" });
  });

  it("returns NFC text so the lead and rest render the same as the stored analysis", () => {
    const text = "Lá Thế Giới khép lại một chặng đường dài của bạn. Hãy ăn mừng.";
    expect(splitLeadSentence(text.normalize("NFD"))).toEqual({
      lead: "Lá Thế Giới khép lại một chặng đường dài của bạn.",
      rest: "Hãy ăn mừng.",
    });
  });
});
