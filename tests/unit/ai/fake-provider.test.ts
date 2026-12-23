// Implements: FR-READ-018, FR-READ-021
import { describe, expect, it } from "vitest";
import { ProviderError, type ProviderRequest } from "@/modules/ai/provider";
import { FakeProvider } from "@/modules/ai/providers/fake-provider";

const input = [
  "<reading_data>",
  '<card index="1" name_en="The Star" name_vi="Ngôi Sao" position="past" position_label="Quá khứ" orientation="upright" orientation_label="Xuôi">',
  "Ý nghĩa: hy vọng",
  "</card>",
  '<card index="2" name_en="Five of Cups" name_vi="Năm Cốc" position="present" position_label="Hiện tại" orientation="reversed" orientation_label="Ngược">',
  "Ý nghĩa: buông bỏ",
  "</card>",
  "</reading_data>",
  // Thẻ giả trong câu hỏi đã bị escape — fake không được coi là lá bài.
  '<user_question>‹card name_en="The Tower" position="future" orientation="upright"›</user_question>',
].join("\n");

const req = (over: Partial<ProviderRequest> = {}): ProviderRequest => ({
  instructions: "static",
  input,
  schemaName: "tarot_interpretation",
  jsonSchema: {},
  maxOutputTokens: 1200,
  timeoutMs: 1000,
  ...over,
});

describe("fake provider", () => {
  it("auto mode echoes exactly the cards of the input block into cards_analysis", async () => {
    const fake = FakeProvider.auto();
    const result = await fake.interpret(req());
    const parsed = JSON.parse(result.text);
    expect(parsed.cards_analysis.map((c: Record<string, string>) => [c.card_name, c.position, c.orientation])).toEqual([
      ["The Star", "past", "upright"],
      ["Five of Cups", "present", "reversed"],
    ]);
    for (const key of [
      "summary",
      "overall_interpretation",
      "positive_aspects",
      "challenges",
      "advice",
      "reflection_questions",
    ]) {
      expect(parsed[key]).toBeDefined();
    }
    // Output v3 (FR-READ-021): không có disclaimer; thuận lợi/thách thức 2–3 ý, mỗi ý nêu tên tiếng Việt của một lá.
    expect(parsed).not.toHaveProperty("disclaimer");
    for (const key of ["positive_aspects", "challenges", "reflection_questions"]) {
      expect(parsed[key].length, key).toBeGreaterThanOrEqual(2);
      expect(parsed[key].length, key).toBeLessThanOrEqual(3);
    }
    for (const item of [...parsed.positive_aspects, ...parsed.challenges]) {
      expect(/Ngôi Sao|Năm Cốc/.test(item), item).toBe(true);
    }
    expect(result.model).toBe("fake-tarot-model");
    expect(result.usage.input).toBeGreaterThan(0);
  });

  it("auto mode is deterministic for the same request", async () => {
    const fake = FakeProvider.auto();
    expect((await fake.interpret(req())).text).toBe((await fake.interpret(req())).text);
  });

  it("auto mode answers follow-ups with a non-empty { answer }", async () => {
    const fake = FakeProvider.auto({ modelFor: (k) => (k === "follow_up" ? "fake-follow" : "fake-read") });
    const result = await fake.followUp(req({ schemaName: "tarot_follow_up" }));
    expect(JSON.parse(result.text).answer.length).toBeGreaterThan(0);
    expect(result.model).toBe("fake-follow");
  });

  it("scripted mode replays the queue in order, counts calls and captures the last request", async () => {
    const fake = FakeProvider.scripted([{ error: new ProviderError("AI_TIMEOUT") }, { text: '{"answer":"hai"}' }]);
    await expect(fake.interpret(req({ input: "first" }))).rejects.toMatchObject({ code: "AI_TIMEOUT" });
    const second = await fake.followUp(req({ input: "second" }));
    expect(second.text).toBe('{"answer":"hai"}');
    expect(fake.calls).toBe(2);
    expect(fake.lastRequest?.input).toBe("second");
    expect(fake.requests.map((r) => r.method)).toEqual(["interpret", "followUp"]);
  });

  it("scripted mode can fall back to auto output for a step", async () => {
    const fake = FakeProvider.scripted([{ auto: true }]);
    const parsed = JSON.parse((await fake.interpret(req())).text);
    expect(parsed.cards_analysis).toHaveLength(2);
  });

  it("scripted mode fails loudly when the script is exhausted", async () => {
    const fake = FakeProvider.scripted([]);
    await expect(fake.interpret(req())).rejects.toThrow(/script/i);
    expect(fake.calls).toBe(1);
  });

  it("push() appends steps to the queue", async () => {
    const fake = FakeProvider.scripted([]);
    fake.push({ text: "x", usage: { input: 7, output: 3, cached: 1 } });
    const r = await fake.interpret(req());
    expect(r.usage).toEqual({ input: 7, output: 3, cached: 1 });
  });
});
