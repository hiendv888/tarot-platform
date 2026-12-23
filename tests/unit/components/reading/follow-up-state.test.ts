// Implements: FR-UI-010, FR-UI-011, FR-READ-015, FR-READ-016 — trạng thái chat hỏi tiếp: ẩn 2 message của luận giải
// gốc, pending chặn lần gửi thứ hai, lỗi giữ nguyên idempotency key khi gửi lại, hết lượt ẩn ô nhập, 422 hiện kênh hỗ
// trợ; vòng gửi lại cùng key khi 202 (2 s, ≤ 30 lần). Không gọi mạng/LLM thật.
import { describe, expect, it } from "vitest";
import type { ApiFailure, ApiResult, ChatMessage, FollowUpOutcome } from "@/components/reading/api-client";
import {
  FOLLOW_UP_LIMIT,
  FOLLOW_UP_MAX_LENGTH,
  PROCESSING_MAX_ATTEMPTS,
  PROCESSING_RETRY_MS,
  answeredCount,
  canCompose,
  chatReducer,
  crisisFromAction,
  deliverFollowUp,
  followUpFailureCopy,
  initialChatState,
  newIdempotencyKey,
  remainingFollowUps,
  startRetry,
  startSend,
  type ChatState,
  type FollowUpDeps,
} from "@/components/reading/follow-up-state";

const at = "2026-12-23T08:00:00.000Z";
const msg = (id: string, role: "user" | "assistant", content = id): ChatMessage => ({ id, role, content, created_at: at });
const initial = [msg("q0", "user", "Câu hỏi gốc"), msg("a0", "assistant", "Tóm tắt luận giải")];

function failure(code: string, status: number, details: unknown = null): ApiFailure {
  return { ok: false, code, status, message: "", details, retryAfterSec: null };
}

function loaded(extra: ChatMessage[] = []): ChatState {
  return chatReducer(initialChatState(null), { type: "loaded", messages: [...initial, ...extra] });
}

describe("chat state", () => {
  it("hides the two messages of the original interpretation", () => {
    const state = loaded([msg("u1", "user"), msg("a1", "assistant")]);
    expect(state.messages.map((m) => m.id)).toEqual(["u1", "a1"]);
    expect(answeredCount(state)).toBe(1);
    expect(remainingFollowUps(state)).toBe(FOLLOW_UP_LIMIT - 1);
  });

  it("starts from server-rendered messages when given", () => {
    const state = initialChatState([...initial, msg("u1", "user"), msg("a1", "assistant")]);
    expect(state.loaded).toBe(true);
    expect(state.messages.map((m) => m.id)).toEqual(["u1", "a1"]);
  });

  it("sends once: a second send while pending produces no request", () => {
    const first = startSend(loaded(), "  Tôi nên làm gì tiếp?  ", "key-1");
    expect(first.request).toEqual({ question: "Tôi nên làm gì tiếp?", idempotency_key: "key-1" });
    expect(first.state.pending).toMatchObject({ question: "Tôi nên làm gì tiếp?", key: "key-1", status: "sending" });
    const second = startSend(first.state, "Câu khác", "key-2");
    expect(second.request).toBeNull();
    expect(second.state).toBe(first.state);
    expect(canCompose(first.state)).toBe(true);
  });

  it("rejects an empty or too long question without a request", () => {
    expect(startSend(loaded(), "   ", "k").request).toBeNull();
    expect(startSend(loaded(), "x".repeat(FOLLOW_UP_MAX_LENGTH + 1), "k").request).toBeNull();
    expect(startSend(loaded(), "x".repeat(FOLLOW_UP_MAX_LENGTH), "k").request).not.toBeNull();
  });

  it("keeps the same idempotency key when retrying after an error", () => {
    const sent = startSend(loaded(), "Câu hỏi", "key-1").state;
    const failed = chatReducer(sent, { type: "failed", key: "key-1", failure: failure("AI_TIMEOUT", 504) });
    expect(failed.pending).toMatchObject({ status: "failed", key: "key-1" });
    const retry = startRetry(failed);
    expect(retry.request).toEqual({ question: "Câu hỏi", idempotency_key: "key-1" });
    expect(retry.state.pending?.status).toBe("sending");
    // Gửi lại khi đang gửi: không có request mới.
    expect(startRetry(retry.state).request).toBeNull();
  });

  it("appends the question and the answer, then frees the composer", () => {
    const sent = startSend(loaded(), "Câu hỏi", "key-1").state;
    const done = chatReducer(sent, { type: "answered", key: "key-1", message: msg("a1", "assistant", "Trả lời") });
    expect(done.pending).toBeNull();
    expect(done.messages.map((m) => [m.role, m.content])).toEqual([
      ["user", "Câu hỏi"],
      ["assistant", "Trả lời"],
    ]);
    expect(remainingFollowUps(done)).toBe(FOLLOW_UP_LIMIT - 1);
  });

  it("ignores a late result for a key that is no longer pending", () => {
    const sent = startSend(loaded(), "Câu hỏi", "key-1").state;
    expect(chatReducer(sent, { type: "answered", key: "other", message: msg("a1", "assistant") })).toBe(sent);
  });

  it("hides the input once 5 follow-ups are answered", () => {
    const five = loaded(Array.from({ length: 5 }, (_, i) => [msg(`u${i}`, "user"), msg(`a${i}`, "assistant")]).flat());
    expect(remainingFollowUps(five)).toBe(0);
    expect(five.limitReached).toBe(true);
    expect(canCompose(five)).toBe(false);
    expect(startSend(five, "Thêm?", "k").request).toBeNull();
  });

  it("hides the input on 409 FOLLOW_UP_LIMIT_REACHED", () => {
    const sent = startSend(loaded(), "Câu hỏi", "key-1").state;
    const state = chatReducer(sent, { type: "failed", key: "key-1", failure: failure("FOLLOW_UP_LIMIT_REACHED", 409) });
    expect(state.limitReached).toBe(true);
    expect(state.pending).toBeNull();
    expect(canCompose(state)).toBe(false);
  });

  it("shows support channels on 422 CRISIS_DETECTED and stops the chat", () => {
    const sent = startSend(loaded(), "Câu hỏi", "key-1").state;
    const state = chatReducer(sent, { type: "failed", key: "key-1", failure: failure("CRISIS_DETECTED", 422, { resources: [] }) });
    expect(state.crisis?.map((r) => r.number)).toEqual(["115", "113", "111"]);
    expect(state.pending).toBeNull();
    expect(canCompose(state)).toBe(false);
  });

  it("escalates 422 CRISIS_DETECTED to the whole result page with the support channels (FR-UI-011)", () => {
    const crisis = crisisFromAction({
      type: "failed",
      key: "key-1",
      failure: failure("CRISIS_DETECTED", 422, { resources: [] }),
    });
    expect(crisis?.map((r) => r.number)).toEqual(["115", "113", "111"]);
    expect(crisis?.every((r) => r.href === `tel:${r.number}`)).toBe(true);
  });

  it("does not escalate other follow-up outcomes", () => {
    expect(crisisFromAction({ type: "failed", key: "key-1", failure: failure("AI_UNAVAILABLE", 502) })).toBeNull();
    expect(crisisFromAction({ type: "failed", key: "key-1", failure: failure("FOLLOW_UP_LIMIT_REACHED", 409) })).toBeNull();
    expect(crisisFromAction({ type: "answered", key: "key-1", message: msg("a1", "assistant") })).toBeNull();
    expect(crisisFromAction({ type: "dismiss" })).toBeNull();
  });

  it("lets the user drop a failed question; a new question gets a new key", () => {
    const sent = startSend(loaded(), "Câu hỏi", "key-1").state;
    const failed = chatReducer(sent, { type: "failed", key: "key-1", failure: failure("AI_UNAVAILABLE", 502) });
    expect(chatReducer(failed, { type: "dismiss" }).pending).toBeNull();
    const replaced = startSend(failed, "Câu mới", "key-2");
    expect(replaced.request).toEqual({ question: "Câu mới", idempotency_key: "key-2" });
  });

  it("chooses fixed copy per error and only offers 'Gửi lại' when it can help", () => {
    expect(followUpFailureCopy(failure("AI_TIMEOUT", 504)).canRetry).toBe(true);
    expect(followUpFailureCopy(failure("RATE_LIMITED", 429)).canRetry).toBe(true);
    expect(followUpFailureCopy(failure("AI_QUOTA_EXCEEDED", 429)).canRetry).toBe(false);
    expect(followUpFailureCopy(failure("AI_NOT_CONFIGURED", 503)).canRetry).toBe(false);
    expect(followUpFailureCopy(failure("AI_TIMEOUT", 504)).text).not.toContain("…");
  });

  it("generates RFC 4122 v4 keys within the 8..100 contract", () => {
    const key = newIdempotencyKey();
    expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(newIdempotencyKey()).not.toBe(key);
  });
});

describe("chat state: delivery", () => {
  const answer: ApiResult<FollowUpOutcome> = { ok: true, status: 200, data: { kind: "answered", message: msg("a1", "assistant") } };
  const processing: ApiResult<FollowUpOutcome> = { ok: true, status: 202, data: { kind: "processing" } };

  function deps(replies: ApiResult<FollowUpOutcome>[], overrides: Partial<FollowUpDeps> = {}) {
    const sent: { question: string; idempotency_key: string }[] = [];
    const sleeps: number[] = [];
    const d: FollowUpDeps & { sent: typeof sent; sleeps: number[] } = {
      sent,
      sleeps,
      ask: async (body) => {
        sent.push(body);
        return replies[Math.min(sent.length - 1, replies.length - 1)];
      },
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      isActive: () => true,
      ...overrides,
    };
    return d;
  }

  const request = { question: "Câu hỏi", idempotency_key: "key-1" };

  it("re-sends the SAME key after 2 s while the server says processing", async () => {
    const d = deps([processing, processing, answer]);
    expect(await deliverFollowUp(request, d)).toMatchObject({ type: "answered", key: "key-1" });
    expect(d.sent).toEqual([request, request, request]);
    expect(d.sleeps).toEqual([PROCESSING_RETRY_MS, PROCESSING_RETRY_MS]);
  });

  it("gives up after 30 processing replies with a retryable failure", async () => {
    const d = deps([processing]);
    const action = await deliverFollowUp(request, d);
    expect(action).toMatchObject({ type: "failed", key: "key-1", failure: { code: "PROCESSING_TIMEOUT" } });
    expect(d.sent).toHaveLength(PROCESSING_MAX_ATTEMPTS);
  });

  it("returns the error as a failed action", async () => {
    const d = deps([failure("AI_UNAVAILABLE", 502)]);
    expect(await deliverFollowUp(request, d)).toMatchObject({ type: "failed", failure: { code: "AI_UNAVAILABLE" } });
  });

  it("stops when the page is gone", async () => {
    const d = deps([processing], { isActive: () => false });
    expect(await deliverFollowUp(request, d)).toBeNull();
    expect(d.sent).toHaveLength(1);
  });
});
