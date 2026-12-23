// Implements: FR-UI-013, FR-ANA-003 — khối "Luận giải này có hữu ích với bạn không?" đặt sau phần luận giải, trước ô hỏi
// tiếp, chỉ khi reading đã COMPLETED (trang kết quả đặt điều kiện). Hai nút bật/tắt 👍/👎 (emoji aria-hidden, tên nút là
// chữ), aria-pressed theo lựa chọn hiện tại, đổi được lựa chọn; đang gửi thì khoá cả hai nút (ref chặn bấm đúp), xong
// thì cảm ơn, lỗi thì quay về lựa chọn đã lưu. Thông báo trong vùng aria-live luôn có mặt.
"use client";

import { useEffect, useId, useRef, useState } from "react";
import { clientFailure } from "@/components/reading/api-client";
import { FEEDBACK_RATINGS, sendFeedback, type FeedbackRating } from "@/components/reading/feedback-client";
import {
  feedbackStatusText,
  finishFeedback,
  initialFeedbackState,
  selectedRating,
  startFeedback,
  type FeedbackState,
} from "@/components/reading/feedback-state";
import { feedbackText as t } from "@/lib/i18n/feedback";

export type FeedbackPromptProps = {
  readingId: string;
  /** `feedback` hiện tại của reading (GET /readings/{id}); `null` khi chưa đánh giá. */
  initial: FeedbackRating | null;
};

const EMOJI: Record<FeedbackRating, string> = { up: "👍", down: "👎" };

const toggleBase =
  "inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm transition-colors " +
  "focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-gold " +
  "disabled:cursor-not-allowed disabled:opacity-60";

export function FeedbackPrompt({ readingId, initial }: FeedbackPromptProps) {
  const [state, setState] = useState<FeedbackState>(() => initialFeedbackState(initial));
  const aliveRef = useRef(false);
  const inFlightRef = useRef(false);
  const titleId = useId();

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  function choose(rating: FeedbackRating) {
    if (inFlightRef.current) return;
    const step = startFeedback(state, rating);
    setState(step.state);
    if (!step.request) return;
    inFlightRef.current = true;
    void sendFeedback(readingId, step.request)
      // sendFeedback không ném theo thiết kế; nhánh này chỉ để nút không bao giờ kẹt ở trạng thái "đang gửi".
      .catch(() => clientFailure("NETWORK_ERROR", 0))
      .then((result) => {
        if (aliveRef.current) setState((current) => finishFeedback(current, result));
      })
      .finally(() => {
        inFlightRef.current = false;
      });
  }

  const selected = selectedRating(state);
  const sending = state.status === "sending";
  const message = feedbackStatusText(state);

  return (
    <section
      aria-labelledby={titleId}
      data-testid="feedback-prompt"
      className="grid gap-3 rounded-2xl border border-line bg-surface/60 p-5 sm:p-6"
    >
      <p id={titleId} className="text-base text-text">
        {t.question}
      </p>
      <div role="group" aria-labelledby={titleId} className="flex flex-wrap gap-2">
        {FEEDBACK_RATINGS.map((rating) => {
          const pressed = selected === rating;
          return (
            <button
              key={rating}
              type="button"
              aria-pressed={pressed}
              disabled={sending}
              onClick={() => choose(rating)}
              data-testid={`feedback-${rating}`}
              className={`${toggleBase} ${
                pressed ? "border-gold bg-surface-raised text-text" : "border-line text-text-muted hover:text-text"
              }`}
            >
              <span aria-hidden="true">{EMOJI[rating]}</span>
              {t.ratings[rating]}
            </button>
          );
        })}
      </div>
      <p
        role="status"
        aria-live="polite"
        data-testid="feedback-status"
        className={`min-h-5 text-sm ${state.status === "error" ? "text-danger" : "text-text-muted"}`}
      >
        {message}
      </p>
    </section>
  );
}
