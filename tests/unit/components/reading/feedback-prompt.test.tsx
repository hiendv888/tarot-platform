// Implements: FR-UI-013 — khối "Luận giải này có hữu ích với bạn không?": hai nút 👍/👎 có nhãn cho trình đọc màn hình,
// aria-pressed theo lựa chọn hiện tại, đổi được lựa chọn, trạng thái đang gửi / lỗi / cảm ơn; không gửi trùng khi đang gửi.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { clientFailure, type ApiFailure } from "@/components/reading/api-client";
import { FeedbackPrompt } from "@/components/reading/feedback-prompt";
import {
  feedbackFailureCopy,
  feedbackStatusText,
  finishFeedback,
  initialFeedbackState,
  selectedRating,
  startFeedback,
} from "@/components/reading/feedback-state";
import { feedbackText as t } from "@/lib/i18n/feedback";
import { READING_ID } from "@/tests/helpers/ui-fixtures";

const failure = (code: string, status: number): ApiFailure => ({ ...clientFailure(code, status), code });
const buttons = (html: string) => html.match(/<button[^>]*>.*?<\/button>/g) ?? [];

describe("feedback prompt render", () => {
  it("asks the FR-UI-013 question with two labelled toggle buttons, none pressed before rating", () => {
    const html = renderToStaticMarkup(<FeedbackPrompt readingId={READING_ID} initial={null} />);
    expect(t.question).toBe("Luận giải này có hữu ích với bạn không?");
    expect(html).toContain(t.question);
    const [up, down] = buttons(html);
    expect(buttons(html)).toHaveLength(2);
    for (const b of [up, down]) {
      expect(b).toContain('type="button"');
      expect(b).toContain('aria-pressed="false"');
    }
    // Emoji chỉ trang trí (aria-hidden); tên nút là chữ cho trình đọc màn hình.
    expect(up).toMatch(/<span aria-hidden="true">👍<\/span>/);
    expect(up).toContain(t.ratings.up);
    expect(down).toMatch(/<span aria-hidden="true">👎<\/span>/);
    expect(down).toContain(t.ratings.down);
    expect(html).toMatch(/role="group"[^>]*aria-labelledby="[^"]+"/);
    expect(html).not.toContain(t.thanks);
  });

  it.each([
    ["up", ['aria-pressed="true"', 'aria-pressed="false"']],
    ["down", ['aria-pressed="false"', 'aria-pressed="true"']],
  ] as const)("marks the stored choice %s as pressed", (initial, expected) => {
    const [up, down] = buttons(renderToStaticMarkup(<FeedbackPrompt readingId={READING_ID} initial={initial} />));
    expect(up).toContain(expected[0]);
    expect(down).toContain(expected[1]);
  });

  it("has a polite live region for sending / thanks / error messages", () => {
    const html = renderToStaticMarkup(<FeedbackPrompt readingId={READING_ID} initial="up" />);
    expect(html).toMatch(/role="status"[^>]*aria-live="polite"|aria-live="polite"[^>]*role="status"/);
    expect(html).toContain('data-testid="feedback-prompt"');
  });
});

describe("feedback state", () => {
  it("starts from the stored choice", () => {
    expect(selectedRating(initialFeedbackState(null))).toBeNull();
    expect(selectedRating(initialFeedbackState("down"))).toBe("down");
    expect(initialFeedbackState("up").status).toBe("idle");
  });

  it("sending marks the choice pressed right away and blocks a second submission until the result arrives", () => {
    const first = startFeedback(initialFeedbackState(null), "up");
    expect(first.request).toBe("up");
    expect(first.state.status).toBe("sending");
    expect(selectedRating(first.state)).toBe("up");

    const second = startFeedback(first.state, "down");
    expect(second.request).toBeNull();
    expect(second.state).toBe(first.state);
  });

  it("thanks the user after the server saves, then lets them change their choice", () => {
    const sent = startFeedback(initialFeedbackState(null), "up");
    const saved = finishFeedback(sent.state, { ok: true, status: 200, data: "up" });
    expect(saved).toMatchObject({ saved: "up", pending: null, status: "thanked", failure: null });
    expect(feedbackStatusText(saved)).toBe(t.thanks);

    const change = startFeedback(saved, "down");
    expect(change.request).toBe("down");
    const changed = finishFeedback(change.state, { ok: true, status: 200, data: "down" });
    expect(selectedRating(changed)).toBe("down");
    expect(changed.status).toBe("thanked");
  });

  it("does not resend the choice that is already saved", () => {
    const state = initialFeedbackState("up");
    const step = startFeedback(state, "up");
    expect(step.request).toBeNull();
    expect(selectedRating(step.state)).toBe("up");
  });

  it("on failure reverts to the last saved choice and shows an error; retrying sends again", () => {
    const sent = startFeedback(initialFeedbackState("up"), "down");
    const failed = finishFeedback(sent.state, failure("NETWORK_ERROR", 0));
    expect(failed).toMatchObject({ saved: "up", pending: null, status: "error" });
    expect(selectedRating(failed)).toBe("up");
    expect(feedbackStatusText(failed)).toBe(t.failures.generic);

    const retry = startFeedback(failed, "down");
    expect(retry.request).toBe("down");

    // Bấm lại lựa chọn đã lưu sau lỗi: không gửi, chỉ gỡ thông báo lỗi.
    const back = startFeedback(failed, "up");
    expect(back.request).toBeNull();
    expect(back.state.status).toBe("idle");
    expect(feedbackStatusText(back.state)).toBe("");
  });

  it("shows the sending message while waiting", () => {
    expect(feedbackStatusText(startFeedback(initialFeedbackState(null), "up").state)).toBe(t.sending);
    expect(feedbackStatusText(initialFeedbackState("up"))).toBe("");
  });

  it.each([
    ["RATE_LIMITED", 429, t.failures.rateLimited],
    ["READING_NOT_COMPLETED", 409, t.failures.notCompleted],
    ["NOT_FOUND", 404, t.failures.notFound],
    ["INTERNAL_ERROR", 500, t.failures.generic],
    ["TIMEOUT", 0, t.failures.generic],
    ["INVALID_RESPONSE", 200, t.failures.generic],
  ])("maps %s to a Vietnamese message", (code, status, text) => {
    expect(feedbackFailureCopy(failure(code, status))).toBe(text);
  });
});
