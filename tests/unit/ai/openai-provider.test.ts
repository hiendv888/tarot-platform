// Implements: FR-READ-018, FR-READ-010
// OpenAIProvider qua SDK option `fetch` giả lập — không bao giờ gọi API thật.
import { describe, expect, it, vi } from "vitest";
import { ProviderError, type ProviderRequest } from "@/modules/ai/provider";
import { OpenAIProvider } from "@/modules/ai/providers/openai-provider";

const TEST_KEY = "test-openai-key-not-real";

const request: ProviderRequest = {
  instructions: "static instructions",
  input: "<user_question>câu hỏi</user_question>",
  schemaName: "tarot_interpretation",
  jsonSchema: { type: "object", properties: { answer: { type: "string" } }, required: ["answer"], additionalProperties: false },
  maxOutputTokens: 1200,
  timeoutMs: 5_000,
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function completed(text: string, extra: Record<string, unknown> = {}) {
  return {
    id: "resp_test",
    object: "response",
    created_at: 1_766_000_000,
    status: "completed",
    model: "m-read-2026-12-01",
    output: [
      {
        id: "msg_test",
        type: "message",
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", text, annotations: [] }],
      },
    ],
    usage: {
      input_tokens: 120,
      input_tokens_details: { cached_tokens: 64, cache_write_tokens: 0 },
      output_tokens: 80,
      output_tokens_details: { reasoning_tokens: 0 },
      total_tokens: 200,
    },
    ...extra,
  };
}

function provider(fetchImpl: (url: string, init?: RequestInit) => Promise<Response>) {
  const fetchSpy = vi.fn(fetchImpl);
  const p = new OpenAIProvider({
    apiKey: TEST_KEY,
    modelFor: (kind) => (kind === "interpretation" ? "m-read" : "m-follow"),
    fetch: fetchSpy as unknown as typeof fetch,
  });
  return { p, fetchSpy };
}

async function errorOf(promise: Promise<unknown>): Promise<ProviderError> {
  const e = await promise.then(
    () => {
      throw new Error("expected rejection");
    },
    (err: unknown) => err,
  );
  expect(e).toBeInstanceOf(ProviderError);
  return e as ProviderError;
}

describe("openai provider", () => {
  it("calls the Responses API with structured output, store:false and the interpretation model", async () => {
    const { p, fetchSpy } = provider(async () => json(200, completed('{"answer":"ok"}')));
    await p.interpret(request);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toMatch(/\/responses$/);
    expect(init?.method).toBe("POST");
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({
      model: "m-read",
      instructions: request.instructions,
      input: request.input,
      max_output_tokens: 1200,
      store: false,
      text: { format: { type: "json_schema", name: "tarot_interpretation", schema: request.jsonSchema, strict: true } },
    });
  });

  it("uses the follow-up model for followUp", async () => {
    const { p, fetchSpy } = provider(async () => json(200, completed('{"answer":"ok"}')));
    const result = await p.followUp(request);
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body)).model).toBe("m-follow");
    expect(result.model).toBe("m-follow");
  });

  it("returns output text, requested model, usage and latency", async () => {
    const { p } = provider(async () => json(200, completed('{"answer":"xin chào"}')));
    const result = await p.interpret(request);
    expect(result.text).toBe('{"answer":"xin chào"}');
    expect(result.model).toBe("m-read");
    expect(result.usage).toEqual({ input: 120, output: 80, cached: 64 });
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    expect(p.modelFor("interpretation")).toBe("m-read");
  });

  it("treats missing usage as zero tokens", async () => {
    const { p } = provider(async () => json(200, completed('{"answer":"x"}', { usage: undefined })));
    expect((await p.interpret(request)).usage).toEqual({ input: 0, output: 0, cached: 0 });
  });

  it("maps 429 to AI_RATE_LIMITED (retryable) and never lets the SDK retry", async () => {
    const { p, fetchSpy } = provider(async () =>
      json(429, { error: { message: "Rate limit reached", type: "requests", code: "rate_limit_exceeded" } }),
    );
    const err = await errorOf(p.interpret(request));
    expect(err).toMatchObject({ code: "AI_RATE_LIMITED", retryable: true, status: 429, model: "m-read" });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("maps 429 insufficient_quota to a non-retryable AI_RATE_LIMITED", async () => {
    const { p } = provider(async () =>
      json(429, { error: { message: "You exceeded your current quota", type: "insufficient_quota", code: "insufficient_quota" } }),
    );
    expect(await errorOf(p.interpret(request))).toMatchObject({ code: "AI_RATE_LIMITED", retryable: false });
  });

  it("maps 401 and 403 to AI_AUTH_ERROR (not retryable) without leaking the key or body", async () => {
    for (const status of [401, 403]) {
      const { p, fetchSpy } = provider(async () =>
        json(status, { error: { message: `Incorrect API key provided: ${TEST_KEY}`, type: "invalid_request_error" } }),
      );
      const err = await errorOf(p.interpret(request));
      expect(err).toMatchObject({ code: "AI_AUTH_ERROR", retryable: false, status });
      expect(err.message).not.toContain(TEST_KEY);
      expect(JSON.stringify(err)).not.toContain(TEST_KEY);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    }
  });

  it("maps 400 to AI_BAD_REQUEST (not retryable)", async () => {
    const { p } = provider(async () => json(400, { error: { message: "Invalid schema", type: "invalid_request_error" } }));
    expect(await errorOf(p.interpret(request))).toMatchObject({ code: "AI_BAD_REQUEST", retryable: false, status: 400 });
  });

  it("maps 5xx to AI_UNAVAILABLE (retryable)", async () => {
    for (const status of [500, 503]) {
      const { p, fetchSpy } = provider(async () => json(status, { error: { message: "server error" } }));
      expect(await errorOf(p.interpret(request))).toMatchObject({ code: "AI_UNAVAILABLE", retryable: true, status });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    }
  });

  it("maps a network failure to AI_UNAVAILABLE (retryable)", async () => {
    const { p } = provider(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await errorOf(p.interpret(request))).toMatchObject({ code: "AI_UNAVAILABLE", retryable: true });
  });

  it("maps the explicit per-request timeout to AI_TIMEOUT (retryable)", async () => {
    const hanging = (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    const { p, fetchSpy } = provider(hanging);
    const err = await errorOf(p.interpret({ ...request, timeoutMs: 25 }));
    expect(err).toMatchObject({ code: "AI_TIMEOUT", retryable: true, model: "m-read" });
    expect(err.latencyMs).toBeGreaterThanOrEqual(0);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("maps status=incomplete to AI_INCOMPLETE (no truncated content returned)", async () => {
    const { p } = provider(async () =>
      json(200, completed('{"summary":"cắt cụ', { status: "incomplete", incomplete_details: { reason: "max_output_tokens" } })),
    );
    expect(await errorOf(p.interpret(request))).toMatchObject({ code: "AI_INCOMPLETE", retryable: false });
  });

  it("maps a refusal in the output to AI_REFUSED", async () => {
    const refusal = completed("", {
      output: [
        {
          id: "msg_r",
          type: "message",
          role: "assistant",
          status: "completed",
          content: [{ type: "refusal", refusal: "I can't help with that." }],
        },
      ],
    });
    const { p } = provider(async () => json(200, refusal));
    expect(await errorOf(p.interpret(request))).toMatchObject({ code: "AI_REFUSED", retryable: false });
  });

  it("maps status=failed to AI_UNAVAILABLE (retryable)", async () => {
    const { p } = provider(async () =>
      json(200, completed("", { status: "failed", error: { code: "server_error", message: "boom" } })),
    );
    expect(await errorOf(p.interpret(request))).toMatchObject({ code: "AI_UNAVAILABLE", retryable: true });
  });
});
