// Implements: FR-READ-018
import { describe, expect, it } from "vitest";
import { loadConfig } from "@/lib/config";
import { AppError } from "@/lib/http/errors";
import { AiNotConfiguredError, getProvider } from "@/modules/ai/provider-factory";
import { FakeProvider } from "@/modules/ai/providers/fake-provider";
import { OpenAIProvider } from "@/modules/ai/providers/openai-provider";

const base = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  ANONYMOUS_SESSION_SECRET: "x".repeat(40),
};

describe("provider factory", () => {
  it("throws AiNotConfiguredError (503 AI_NOT_CONFIGURED) when AI_PROVIDER=openai has no key", () => {
    const cfg = loadConfig({ ...base, AI_PROVIDER: "openai", OPENAI_MODEL: "m" });
    let err: unknown;
    try {
      getProvider(cfg);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(AiNotConfiguredError);
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ code: "AI_NOT_CONFIGURED", status: 503, reason: "missing_api_key" });
  });

  it("throws AiNotConfiguredError when no model can be resolved", () => {
    const cfg = loadConfig({ ...base, AI_PROVIDER: "openai", OPENAI_API_KEY: "test-key" });
    expect(() => getProvider(cfg)).toThrow(AiNotConfiguredError);
  });

  it("returns OpenAIProvider with per-kind models from env", () => {
    const cfg = loadConfig({
      ...base,
      AI_PROVIDER: "openai",
      OPENAI_API_KEY: "test-key",
      OPENAI_MODEL_READING: "m-read",
      OPENAI_MODEL_FOLLOWUP: "m-follow",
    });
    const p = getProvider(cfg);
    expect(p).toBeInstanceOf(OpenAIProvider);
    expect(p.name).toBe("openai");
    expect(p.modelFor("interpretation")).toBe("m-read");
    expect(p.modelFor("follow_up")).toBe("m-follow");
  });

  it("falls back to OPENAI_MODEL when the per-kind variable is missing", () => {
    const cfg = loadConfig({
      ...base,
      AI_PROVIDER: "openai",
      OPENAI_API_KEY: "test-key",
      OPENAI_MODEL: "m-default",
      OPENAI_MODEL_READING: "m-read",
    });
    const p = getProvider(cfg);
    expect(p.modelFor("interpretation")).toBe("m-read");
    expect(p.modelFor("follow_up")).toBe("m-default");
  });

  it("returns FakeProvider (auto) for AI_PROVIDER=fake", () => {
    const p = getProvider(loadConfig({ ...base, AI_PROVIDER: "fake" }));
    expect(p).toBeInstanceOf(FakeProvider);
    expect(p.name).toBe("fake");
  });

  it("refuses the fake provider on Vercel production", () => {
    const cfg = loadConfig({ ...base, AI_PROVIDER: "fake", VERCEL_ENV: "production" });
    expect(() => getProvider(cfg)).toThrow(AiNotConfiguredError);
  });
});
