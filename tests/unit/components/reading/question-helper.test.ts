// Implements: FR-UI-012 — hỗ trợ đặt câu hỏi ở /reading/new: 3 câu hỏi mẫu mở theo chủ đề và gợi ý không chặn
// (heuristic thuần, không gọi AI) khi câu hỏi ngắn hơn 20 ký tự hoặc có dạng có/không.
import { describe, expect, it } from "vitest";
import { TOPICS, validateDraft } from "@/components/reading/draft";
import { OPEN_QUESTION_MIN_LENGTH, openQuestionHint, sampleQuestionsFor } from "@/components/reading/question-helper";
import { classifyQuestion } from "@/modules/ai/safety";

describe("openQuestionHint — câu hỏi ngắn", () => {
  it("dùng ngưỡng 20 ký tự", () => {
    expect(OPEN_QUESTION_MIN_LENGTH).toBe(20);
  });

  it("không gợi ý khi ô câu hỏi còn trống (lỗi rỗng do validate lo)", () => {
    expect(openQuestionHint("")).toBeNull();
    expect(openQuestionHint("   \n ")).toBeNull();
  });

  it("gợi ý 'short' khi câu hỏi sau trim ngắn hơn 20 ký tự", () => {
    expect(openQuestionHint("Tình yêu sắp tới?")).toBe("short");
    expect(openQuestionHint("   Công việc   ")).toBe("short");
    expect(openQuestionHint("a".repeat(19))).toBe("short");
  });

  it("không gợi ý khi câu hỏi mở đủ 20 ký tự", () => {
    expect(openQuestionHint("a".repeat(20))).toBeNull();
    expect(openQuestionHint("Mình cần chú ý điều gì?")).toBeNull();
  });

  it("đếm độ dài sau chuẩn hoá NFC, nên chữ tổ hợp (NFD) không làm câu ngắn thành đủ dài", () => {
    const nfd = "Điều gì đang chờ?".normalize("NFD");
    expect(nfd.length).toBeGreaterThanOrEqual(20);
    expect(openQuestionHint(nfd)).toBe("short");
  });
});

describe("openQuestionHint — câu hỏi có/không", () => {
  it.each([
    "Có nên nghỉ việc không?",
    "Tôi có nên nghỉ việc để học tiếp trong năm nay?",
    "Mình CÓ NÊN chuyển sang công ty mới hay ở lại?",
    "Anh ấy có quay lại với mình không?",
    "Công việc mới có hợp với mình không ạ?",
    "Người ấy còn nhớ đến mình không nhỉ",
    "Mình chọn ngành này là đúng hướng đúng không?",
    "Anh ấy thật lòng với mình, phải không?",
    "Mình xin tăng lương trong tháng này được không?",
    "Liệu mình sẽ đỗ kỳ thi cuối năm này không?",
    "Mình nên nói thật với gia đình hay không?",
    "Đã đến lúc mình thay đổi công việc chưa?",
    "Anh ấy có yêu mình thật lòng ko?",
    "Anh ấy có yêu mình thật lòng khong",
    "Anh ấy có quay lại với mình không ? ?",
  ])("nhận ra dạng có/không: %s", (question) => {
    expect(openQuestionHint(question)).toBe("closed");
  });

  it("so khớp không phân biệt hoa thường và chuẩn hoá NFC", () => {
    expect(openQuestionHint("ANH ẤY CÓ QUAY LẠI VỚI MÌNH KHÔNG?")).toBe("closed");
    expect(openQuestionHint("Anh ấy có quay lại với mình không?".normalize("NFD"))).toBe("closed");
    expect(openQuestionHint("Tôi CÓ NÊN đi du học năm sau?".normalize("NFD"))).toBe("closed");
  });

  it("ưu tiên 'closed' khi câu hỏi vừa ngắn vừa có/không", () => {
    expect(openQuestionHint("Có nên đi không?")).toBe("closed");
  });

  it.each([
    "Điều gì đang cản trở mình trong mối quan hệ này?",
    "Mình cần chú ý điều gì để phát triển trong công việc lúc này?",
    "Vì sao mình hay cảm thấy không yên trong công việc?",
    "Điều gì đang khiến không khí trong gia đình trở nên căng thẳng?",
    "Làm sao để mình được không gian riêng nhiều hơn?",
    "Mình cần chuẩn bị tài liệu gì để không bị trượt phỏng vấn?",
    "Có điều gì mình cần biết về công việc mới không bao lâu nữa sẽ bắt đầu?",
    "Làm thế nào để mình không còn lo lắng về chuyện tiền bạc?",
    "Điều gì mình chưa nhìn thấy trong mối quan hệ hiện tại?",
  ])("không gợi ý với câu hỏi mở: %s", (question) => {
    expect(openQuestionHint(question)).toBeNull();
  });
});

describe("câu hỏi mẫu theo chủ đề", () => {
  it("có đúng 3 câu hỏi cho mỗi chủ đề trong 5 chủ đề", () => {
    for (const topic of TOPICS) {
      expect(sampleQuestionsFor(topic), topic).toHaveLength(3);
    }
  });

  it("mỗi chủ đề có bộ câu hỏi riêng, không trùng nhau", () => {
    const all = TOPICS.flatMap((topic) => sampleQuestionsFor(topic));
    expect(new Set(all).size).toBe(all.length);
  });

  it("mọi câu hỏi mẫu là câu hỏi mở hợp lệ: không kích hoạt gợi ý, qua validate nháp, kết thúc bằng dấu hỏi", () => {
    for (const topic of TOPICS) {
      for (const question of sampleQuestionsFor(topic)) {
        expect(openQuestionHint(question), question).toBeNull();
        expect(validateDraft({ question, topic }).ok, question).toBe(true);
        expect(question.trim(), question).toBe(question);
        expect(question.endsWith("?"), question).toBe(true);
      }
    }
  });

  it("không câu hỏi mẫu nào bị bộ phân loại khủng hoảng chặn (R4)", () => {
    for (const topic of TOPICS) {
      for (const question of sampleQuestionsFor(topic)) {
        expect(classifyQuestion(question).label, question).toBe("safe");
      }
    }
  });

  it("không câu hỏi mẫu nào hỏi tiên đoán chắc chắn hay xin lời khuyên tài chính cụ thể", () => {
    const forbidden = /(có nên|bao giờ|khi nào|chắc chắn|sẽ .*không\?$|mua|bán|đầu tư|cổ phiếu|vay|lãi)/iu;
    for (const topic of TOPICS) {
      for (const question of sampleQuestionsFor(topic)) {
        expect(question, question).not.toMatch(forbidden);
      }
    }
  });
});
