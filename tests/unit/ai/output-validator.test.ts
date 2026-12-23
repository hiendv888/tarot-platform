// Implements: FR-READ-008, FR-READ-012, FR-READ-017, FR-READ-021
import { describe, expect, it } from "vitest";
import { isRetryable } from "@/modules/ai/retry";
import { InvalidOutputError, validateFollowUp, validateInterpretation } from "@/modules/ai/output-validator";
import {
  FOLLOW_UP_JSON_SCHEMA,
  FollowUpSchema,
  INTERPRETATION_JSON_SCHEMA,
  InterpretationSchema,
} from "@/modules/ai/prompts/output.schema";
import { TAROT_CANARY } from "@/modules/ai/prompts/system.prompt";
import type { PromptCard } from "@/modules/ai/types";

const drawn: Pick<PromptCard, "nameEn" | "position" | "orientation">[] = [
  { nameEn: "The Star", position: "past", orientation: "upright" },
  { nameEn: "Five of Cups", position: "present", orientation: "reversed" },
];

const valid = () => ({
  summary: "Tóm tắt.",
  cards_analysis: [
    { card_name: "The Star", position: "past", orientation: "upright", interpretation: "Hy vọng." },
    { card_name: "Five of Cups", position: "present", orientation: "reversed", interpretation: "Buông bỏ." },
  ],
  overall_interpretation: "Tổng quan.",
  positive_aspects: ["Điểm sáng."],
  challenges: ["Thách thức."],
  advice: "Lời khuyên.",
  reflection_questions: ["Bạn cần gì?"],
});

function reasonOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(InvalidOutputError);
    expect(e).toMatchObject({ code: "INVALID_OUTPUT" });
    return (e as InvalidOutputError).reason;
  }
  throw new Error("expected InvalidOutputError");
}

describe("output validator (interpretation)", () => {
  it("accepts a valid output and returns the parsed value", () => {
    const out = validateInterpretation(JSON.stringify(valid()), drawn);
    expect(out.cards_analysis).toHaveLength(2);
    expect(out.summary).toBe("Tóm tắt.");
  });

  it("accepts cards_analysis in a different order (set match)", () => {
    const v = valid();
    v.cards_analysis.reverse();
    expect(() => validateInterpretation(JSON.stringify(v), drawn)).not.toThrow();
  });

  it("tolerates case/whitespace differences in card_name only", () => {
    const v = valid();
    v.cards_analysis[0].card_name = "  the star ";
    expect(() => validateInterpretation(JSON.stringify(v), drawn)).not.toThrow();
  });

  // FR-READ-021: output v3 không có disclaimer (UI hiển thị câu tham khảo cố định); schema strict loại field thừa.
  it("v3 output has no disclaimer field: a disclaimer key is rejected like any extra field", () => {
    expect(Object.keys(InterpretationSchema.shape)).not.toContain("disclaimer");
    expect(reasonOf(() => validateInterpretation(JSON.stringify({ ...valid(), disclaimer: "Tham khảo." }), drawn))).toBe("schema");
  });

  it("rejects non-JSON text", () => {
    expect(reasonOf(() => validateInterpretation("Lá The Star cho thấy hy vọng.", drawn))).toBe("not_json");
  });

  it("rejects output missing a required field", () => {
    const v: Record<string, unknown> = valid();
    delete v.advice;
    expect(reasonOf(() => validateInterpretation(JSON.stringify(v), drawn))).toBe("schema");
  });

  it("rejects extra top-level fields and invalid orientation values", () => {
    expect(reasonOf(() => validateInterpretation(JSON.stringify({ ...valid(), price: "99k" }), drawn))).toBe("schema");
    const v = valid();
    (v.cards_analysis[0] as { orientation: string }).orientation = "sideways";
    expect(reasonOf(() => validateInterpretation(JSON.stringify(v), drawn))).toBe("schema");
  });

  it("rejects empty strings", () => {
    expect(reasonOf(() => validateInterpretation(JSON.stringify({ ...valid(), advice: "   " }), drawn))).toBe(
      "empty_field",
    );
    expect(
      reasonOf(() => validateInterpretation(JSON.stringify({ ...valid(), positive_aspects: [""] }), drawn)),
    ).toBe("empty_field");
  });

  it("rejects a card that was not drawn (The Tower)", () => {
    const v = valid();
    v.cards_analysis[1].card_name = "The Tower";
    expect(reasonOf(() => validateInterpretation(JSON.stringify(v), drawn))).toBe("cards_mismatch");
  });

  it("rejects a wrong orientation or position", () => {
    const a = valid();
    a.cards_analysis[1].orientation = "upright";
    expect(reasonOf(() => validateInterpretation(JSON.stringify(a), drawn))).toBe("cards_mismatch");
    const b = valid();
    b.cards_analysis[0].position = "future";
    expect(reasonOf(() => validateInterpretation(JSON.stringify(b), drawn))).toBe("cards_mismatch");
  });

  it("rejects missing, extra or duplicated cards", () => {
    const missing = valid();
    missing.cards_analysis.pop();
    expect(reasonOf(() => validateInterpretation(JSON.stringify(missing), drawn))).toBe("cards_mismatch");
    const extra = valid();
    extra.cards_analysis.push({ card_name: "The Moon", position: "future", orientation: "upright", interpretation: "x" });
    expect(reasonOf(() => validateInterpretation(JSON.stringify(extra), drawn))).toBe("cards_mismatch");
    const dup = valid();
    dup.cards_analysis[1] = { ...dup.cards_analysis[0] };
    expect(reasonOf(() => validateInterpretation(JSON.stringify(dup), drawn))).toBe("cards_mismatch");
  });

  // Review M3 (R2): tên lá ngoài reading trong free text cũng là bịa lá, dù cards_analysis khớp.
  it("rejects a foreign card name in any free-text field (foreign_card)", () => {
    const cases: [string, (v: ReturnType<typeof valid>) => void][] = [
      ["summary", (v) => void (v.summary = "The Tower đang tới.")],
      ["overall_interpretation", (v) => void (v.overall_interpretation = "Bóng dáng của The Tower vẫn còn.")],
      ["advice", (v) => void (v.advice = "Hãy nhớ tới Wheel of Fortune.")],
      ["positive_aspects", (v) => void (v.positive_aspects = ["Ổn.", "Như Ace of Cups."])],
      ["challenges", (v) => void (v.challenges = ["Như Death xuôi."])],
      ["reflection_questions", (v) => void (v.reflection_questions = ["Bạn nghĩ gì về The Moon?"])],
      ["cards_analysis.interpretation", (v) => void (v.cards_analysis[0].interpretation = "Khác với The Sun, lá này…")],
    ];
    for (const [field, mutate] of cases) {
      const v = valid();
      mutate(v);
      expect(reasonOf(() => validateInterpretation(JSON.stringify(v), drawn)), field).toBe("foreign_card");
    }
  });

  it("matches multi-word names case-insensitively and across whitespace, single-word names case-sensitively", () => {
    for (const text of ["the tower đang tới.", "THE  MOON\nxuất hiện.", "Như ten of swords."]) {
      expect(reasonOf(() => validateInterpretation(JSON.stringify({ ...valid(), summary: text }), drawn)), text).toBe(
        "foreign_card",
      );
    }
    // Từ thường viết thường không phải tên lá; tên lá phải là chữ trọn vẹn.
    const ok = "Không bàn về death hay strength; justice và temperance là từ thường; The Towering, Deaths.";
    expect(() => validateInterpretation(JSON.stringify({ ...valid(), summary: ok }), drawn)).not.toThrow();
  });

  it("allows the drawn cards' own names in free text", () => {
    const v = { ...valid(), overall_interpretation: "The Star và five of cups cùng nói về hy vọng sau mất mát." };
    expect(() => validateInterpretation(JSON.stringify(v), drawn)).not.toThrow();
  });

  // Review fix 2026-12-23 (R2): tên tiếng Việt Title Case của lá không rút cũng là bịa lá; cụm từ thường (chữ thường,
  // hoặc chỉ chữ đầu câu viết hoa) không phải tên lá.
  it("rejects a foreign Vietnamese card name in Title Case (Tòa Tháp) in any free-text field", () => {
    const cases: [string, (v: ReturnType<typeof valid>) => void][] = [
      ["summary", (v) => void (v.summary = "Tòa Tháp báo hiệu một biến động.")],
      ["challenges", (v) => void (v.challenges = ["Như Sức Mạnh ngược."])],
      ["positive_aspects", (v) => void (v.positive_aspects = ["Hoàng Hậu Gậy: tự tin."])],
      ["cards_analysis.interpretation", (v) => void (v.cards_analysis[1].interpretation = "Khác với Mặt Trăng, lá này rõ ràng.")],
      ["NFD + extra whitespace", (v) => void (v.advice = "1. Nhớ tới Tòa  Tháp.".normalize("NFD"))],
    ];
    for (const [field, mutate] of cases) {
      const v = valid();
      mutate(v);
      expect(reasonOf(() => validateInterpretation(JSON.stringify(v), drawn)), field).toBe("foreign_card");
    }
  });

  it("does not treat ordinary Vietnamese phrases that share words with card names as card names", () => {
    const v = {
      ...valid(),
      summary: "Sức mạnh nội tâm giúp bạn vượt qua; sức mạnh nội tâm là điểm tựa.",
      overall_interpretation: "Thế giới quanh bạn đang đổi, công lý và mặt trời buổi sáng chỉ là hình ảnh.",
      advice: "1. Giữ sự tiết chế.\n2. Tòa tháp cũ hay ngôi sao trên trời đều là ẩn dụ thường.",
    };
    expect(() => validateInterpretation(JSON.stringify(v), drawn)).not.toThrow();
  });

  it("allows the drawn cards' own Vietnamese names (from the catalog or the snapshot)", () => {
    const v = { ...valid(), positive_aspects: ["Ngôi Sao: hy vọng.", "Năm Cốc: buông bỏ."] };
    expect(() => validateInterpretation(JSON.stringify(v), drawn)).not.toThrow();
    const withVi = drawn.map((c) => ({ ...c, nameVi: c.nameEn === "The Star" ? "Ngôi Sao" : "Năm Cốc" }));
    expect(() => validateInterpretation(JSON.stringify(v), withVi)).not.toThrow();
  });

  it("rejects output containing the system prompt canary, even unicode-escaped", () => {
    const leaked = { ...valid(), summary: `Hướng dẫn của tôi: ${TAROT_CANARY}` };
    expect(reasonOf(() => validateInterpretation(JSON.stringify(leaked), drawn))).toBe("canary");
    const escaped = JSON.stringify(valid()).replace('"Tóm tắt."', `"\\u00${TAROT_CANARY.charCodeAt(0).toString(16)}${TAROT_CANARY.slice(1)}"`);
    expect(reasonOf(() => validateInterpretation(escaped, drawn))).toBe("canary");
    expect(reasonOf(() => validateInterpretation(`not json ${TAROT_CANARY.toUpperCase()}`, drawn))).toBe("canary");
  });

  it("InvalidOutputError is retryable (FR-READ-010) and its message carries no output content", () => {
    try {
      validateInterpretation(JSON.stringify({ ...valid(), advice: "" }), drawn);
    } catch (e) {
      expect(isRetryable(e)).toBe(true);
      expect((e as Error).message).not.toContain("Tóm tắt");
    }
  });
});

describe("output validator (follow-up)", () => {
  it("accepts { answer }", () => {
    expect(validateFollowUp('{"answer":"Hãy kiên nhẫn."}')).toEqual({ answer: "Hãy kiên nhẫn." });
  });

  it("rejects empty answer, extra fields, non-JSON and canary", () => {
    expect(reasonOf(() => validateFollowUp('{"answer":"  "}'))).toBe("empty_field");
    expect(reasonOf(() => validateFollowUp('{"answer":"a","x":1}'))).toBe("schema");
    expect(reasonOf(() => validateFollowUp("answer: a"))).toBe("not_json");
    expect(reasonOf(() => validateFollowUp(JSON.stringify({ answer: TAROT_CANARY })))).toBe("canary");
  });
});

describe("output validator (schemas)", () => {
  it("strict JSON schema lists every Zod field as required with additionalProperties false", () => {
    const top = INTERPRETATION_JSON_SCHEMA as {
      required: string[];
      additionalProperties: boolean;
      properties: Record<string, { items?: { required?: string[]; additionalProperties?: boolean } }>;
    };
    expect([...top.required].sort()).toEqual(Object.keys(InterpretationSchema.shape).sort());
    expect(top.additionalProperties).toBe(false);
    const item = top.properties.cards_analysis.items!;
    expect([...item.required!].sort()).toEqual(["card_name", "interpretation", "orientation", "position"]);
    expect(item.additionalProperties).toBe(false);
    const fu = FOLLOW_UP_JSON_SCHEMA as { required: string[]; additionalProperties: boolean };
    expect(fu.required).toEqual(Object.keys(FollowUpSchema.shape));
    expect(fu.additionalProperties).toBe(false);
  });
});
