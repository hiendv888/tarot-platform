// Implements: FR-READ-016 — trần AI toàn hệ thống/ngày hiển thị câu riêng, không mời thử lại.
import { describe, expect, it } from "vitest";
import { interpretFailureCopy, viewFromFailure } from "@/components/reading/interpretation-state";
import { followUpFailureCopy } from "@/components/reading/follow-up-state";
import type { ApiFailure } from "@/components/reading/api-client";

const failure = { ok: false, code: "AI_DAILY_CAP_REACHED", message: "x", status: 503, details: {}, retryAfterSec: 3600 } as unknown as ApiFailure;

describe("AI_DAILY_CAP_REACHED copy", () => {
  it("interpretation: terminal, no retry, dedicated copy", () => {
    const view = viewFromFailure(failure);
    expect(view).toMatchObject({ kind: "failed", canRetry: false });
    expect(interpretFailureCopy(view).title).toContain("giới hạn luận giải hôm nay");
  });

  it("follow-up: no resend, dedicated copy", () => {
    const copy = followUpFailureCopy(failure);
    expect(copy.canRetry).toBe(false);
    expect(copy.text).toContain("giới hạn luận giải hôm nay");
  });
});
