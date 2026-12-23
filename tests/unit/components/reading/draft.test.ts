// Implements: FR-UI-004, FR-UI-012 — validate câu hỏi nháp (trim, 3..500) + chủ đề + bối cảnh tuỳ chọn (trim, ≤ 500);
// lưu nháp ở sessionStorage, không vào URL (R5).
import { describe, expect, it } from "vitest";
import {
  CONTEXT_MAX_LENGTH,
  DRAFT_STORAGE_KEY,
  QUESTION_MAX_LENGTH,
  QUESTION_MIN_LENGTH,
  TOPICS,
  clearDraft,
  questionLength,
  readDraft,
  saveDraft,
  validateDraft,
  type StorageLike,
} from "@/components/reading/draft";
import { vi as t } from "@/lib/i18n/vi";

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

const throwingStorage: StorageLike = {
  getItem: () => {
    throw new Error("SecurityError");
  },
  setItem: () => {
    throw new Error("QuotaExceededError");
  },
  removeItem: () => {
    throw new Error("SecurityError");
  },
};

describe("draft validation", () => {
  it("rejects an empty question", () => {
    expect(validateDraft({ question: "", topic: "general" })).toEqual({ ok: false, errors: { question: "empty" } });
  });

  it("rejects a whitespace-only question as empty", () => {
    expect(validateDraft({ question: "  \n\t ", topic: "love" })).toEqual({ ok: false, errors: { question: "empty" } });
  });

  it("rejects a question shorter than 3 characters after trim", () => {
    expect(validateDraft({ question: "  ab ", topic: "love" })).toEqual({ ok: false, errors: { question: "too_short" } });
  });

  it("accepts exactly 3 characters", () => {
    expect(validateDraft({ question: "abc", topic: "career" })).toEqual({
      ok: true,
      draft: { question: "abc", topic: "career", context: "" },
    });
  });

  it("accepts exactly 500 characters", () => {
    const question = "a".repeat(QUESTION_MAX_LENGTH);
    expect(validateDraft({ question, topic: "finance" })).toEqual({ ok: true, draft: { question, topic: "finance", context: "" } });
  });

  it("rejects a question longer than 500 characters", () => {
    expect(validateDraft({ question: "a".repeat(501), topic: "family" })).toEqual({
      ok: false,
      errors: { question: "too_long" },
    });
  });

  it("measures length after trim, so surrounding whitespace does not push a 500-char question over", () => {
    const result = validateDraft({ question: `  ${"b".repeat(500)}  \n`, topic: "general" });
    expect(result).toEqual({ ok: true, draft: { question: "b".repeat(500), topic: "general", context: "" } });
  });

  it("returns the trimmed question to be saved", () => {
    expect(validateDraft({ question: "  Tôi nên làm gì?  ", topic: "general" })).toEqual({
      ok: true,
      draft: { question: "Tôi nên làm gì?", topic: "general", context: "" },
    });
  });

  it("rejects a topic outside the five allowed topics", () => {
    expect(validateDraft({ question: "Công việc sắp tới?", topic: "health" })).toEqual({
      ok: false,
      errors: { topic: "invalid" },
    });
  });

  it("reports both errors together", () => {
    expect(validateDraft({ question: "", topic: "" })).toEqual({
      ok: false,
      errors: { question: "empty", topic: "invalid" },
    });
  });

  it("counts the trimmed length for the live counter", () => {
    expect(questionLength("  abc  ")).toBe(3);
    expect(QUESTION_MIN_LENGTH).toBe(3);
    expect(QUESTION_MAX_LENGTH).toBe(500);
  });
});

describe("draft context (FR-UI-012, FR-READ-020)", () => {
  it("allows at most 500 characters of context", () => {
    expect(CONTEXT_MAX_LENGTH).toBe(500);
  });

  it("treats a missing context (old draft shape) as an empty context", () => {
    expect(validateDraft({ question: "Công việc tới?", topic: "career" })).toEqual({
      ok: true,
      draft: { question: "Công việc tới?", topic: "career", context: "" },
    });
  });

  it("trims the context and keeps it in the validated draft", () => {
    expect(validateDraft({ question: "Công việc tới?", topic: "career", context: "  Mình vừa đổi nhóm.\n " })).toEqual({
      ok: true,
      draft: { question: "Công việc tới?", topic: "career", context: "Mình vừa đổi nhóm." },
    });
  });

  it("turns a whitespace-only context into an empty context", () => {
    const result = validateDraft({ question: "Công việc tới?", topic: "career", context: " \n\t " });
    expect(result).toEqual({ ok: true, draft: { question: "Công việc tới?", topic: "career", context: "" } });
  });

  it("accepts exactly 500 characters of context after trim", () => {
    const context = "c".repeat(CONTEXT_MAX_LENGTH);
    expect(validateDraft({ question: "Công việc tới?", topic: "career", context: `  ${context} ` })).toEqual({
      ok: true,
      draft: { question: "Công việc tới?", topic: "career", context },
    });
  });

  it("rejects a context longer than 500 characters", () => {
    expect(validateDraft({ question: "Công việc tới?", topic: "career", context: "c".repeat(501) })).toEqual({
      ok: false,
      errors: { context: "too_long" },
    });
  });
});

describe("draft topics", () => {
  it("offers exactly the five topics, in order, with Vietnamese labels", () => {
    expect(TOPICS).toEqual(["love", "career", "finance", "family", "general"]);
    expect(TOPICS.map((topic) => t.topics[topic])).toEqual([
      "Tình yêu",
      "Công việc",
      "Tài chính",
      "Gia đình",
      "Tổng quan",
    ]);
  });
});

describe("draft storage", () => {
  it("saves {question, topic, context} as JSON under sessionStorage key tarot.draft", () => {
    const storage = memoryStorage();
    expect(saveDraft(storage, { question: "Tình cảm của tôi?", topic: "love", context: "Mới quen ba tháng." })).toBe(true);
    expect(DRAFT_STORAGE_KEY).toBe("tarot.draft");
    expect(JSON.parse(storage.data.get("tarot.draft")!)).toEqual({
      question: "Tình cảm của tôi?",
      topic: "love",
      context: "Mới quen ba tháng.",
    });
  });

  it("saves only the three draft fields, never anything else passed in", () => {
    const storage = memoryStorage();
    const sneaky = { question: "abc", topic: "love", context: "", cards: ["major_00"] } as unknown as Parameters<
      typeof saveDraft
    >[1];
    expect(saveDraft(storage, sneaky)).toBe(true);
    expect(Object.keys(JSON.parse(storage.data.get("tarot.draft")!)).sort()).toEqual(["context", "question", "topic"]);
  });

  it("reports failure instead of throwing when storage is blocked or missing", () => {
    expect(saveDraft(throwingStorage, { question: "abc", topic: "love", context: "" })).toBe(false);
    expect(saveDraft(null, { question: "abc", topic: "love", context: "" })).toBe(false);
  });

  it("reads back a valid draft with its context", () => {
    const storage = memoryStorage({
      "tarot.draft": JSON.stringify({ question: "Câu hỏi?", topic: "family", context: "Bố mẹ sắp chuyển nhà." }),
    });
    expect(readDraft(storage)).toEqual({ question: "Câu hỏi?", topic: "family", context: "Bố mẹ sắp chuyển nhà." });
  });

  it("reads an old draft saved before context existed, with an empty context", () => {
    const storage = memoryStorage({ "tarot.draft": JSON.stringify({ question: "Câu hỏi?", topic: "family" }) });
    expect(readDraft(storage)).toEqual({ question: "Câu hỏi?", topic: "family", context: "" });
  });

  it("round-trips a draft through save and read", () => {
    const storage = memoryStorage();
    const draft = { question: "Mình cần chú ý điều gì?", topic: "career", context: "Vừa lên trưởng nhóm." } as const;
    saveDraft(storage, draft);
    expect(readDraft(storage)).toEqual(draft);
  });

  it.each([
    ["not JSON", "{oops"],
    ["wrong shape", JSON.stringify({ q: "x" })],
    ["invalid topic", JSON.stringify({ question: "Câu hỏi?", topic: "health" })],
    ["too long", JSON.stringify({ question: "a".repeat(501), topic: "love" })],
    ["array", JSON.stringify(["Câu hỏi?", "love"])],
    ["context not a string", JSON.stringify({ question: "Câu hỏi?", topic: "love", context: 42 })],
    ["context too long", JSON.stringify({ question: "Câu hỏi?", topic: "love", context: "c".repeat(501) })],
  ])("ignores a stored draft that is %s", (_label, raw) => {
    expect(readDraft(memoryStorage({ "tarot.draft": raw }))).toBeNull();
  });

  it("returns null when nothing is stored or storage is unavailable", () => {
    expect(readDraft(memoryStorage())).toBeNull();
    expect(readDraft(throwingStorage)).toBeNull();
    expect(readDraft(null)).toBeNull();
  });

  it("clears the draft", () => {
    const storage = memoryStorage({ "tarot.draft": "{}" });
    expect(clearDraft(storage)).toBe(true);
    expect(storage.data.has("tarot.draft")).toBe(false);
    expect(clearDraft(throwingStorage)).toBe(false);
  });
});
