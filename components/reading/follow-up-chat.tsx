// Implements: FR-UI-010, FR-UI-011, FR-READ-012, FR-SEC-007, FR-HIST-008 — ô hỏi tiếp dưới kết quả (chỉ khi reading đã
// COMPLETED). Hội thoại đã lưu hiện từ server (không gọi LLM), bỏ 2 message của luận giải gốc. Gửi: câu hỏi hiện ngay,
// nút khoá tới khi có kết quả (ref chặn bấm đúp), idempotency key sinh một lần cho mỗi câu hỏi và giữ khi "Gửi lại".
// Disclaimer cố định dưới mỗi câu trả lời (R3). Hết 5 lượt ⇒ ẩn ô nhập; 422 CRISIS_DETECTED ⇒ báo lên trang kết quả qua
// `onCrisis` để cả view (lá, luận giải, chat) được thay bằng màn hình hỗ trợ (FR-UI-011); không có `onCrisis` thì hiện
// kênh hỗ trợ ngay trong khối chat. Nội dung là text node (R11).
"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  askFollowUp,
  clientFailure,
  getMessages,
  type ChatMessage,
  type FollowUpBody,
  type SupportLink,
} from "@/components/reading/api-client";
import {
  FOLLOW_UP_LIMIT,
  FOLLOW_UP_MAX_LENGTH,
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
  type ChatAction,
  type ChatState,
  type PendingSend,
} from "@/components/reading/follow-up-state";
import { SupportScreen } from "@/components/reading/support-screen";
import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { resultText } from "@/lib/i18n/result";
import { vi } from "@/lib/i18n/vi";

const t = resultText.followUp;

export type FollowUpChatProps = {
  readingId: string;
  /** Toàn bộ hội thoại do server render; `null` ⇒ tải qua `GET /readings/{id}/messages` khi mở. */
  initialMessages: ChatMessage[] | null;
  /** 422 CRISIS_DETECTED: trang kết quả thay cả view bằng màn hình hỗ trợ (FR-UI-011). */
  onCrisis?: (resources: SupportLink[]) => void;
};

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

export function FollowUpChat({ readingId, initialMessages, onCrisis }: FollowUpChatProps) {
  const [state, setState] = useState<ChatState>(() => initialChatState(initialMessages));
  const [draft, setDraft] = useState("");
  const aliveRef = useRef(false);
  const inFlightRef = useRef(false);
  const loadStartedRef = useRef(false);
  const titleId = useId();
  const inputId = useId();
  const counterId = useId();
  const needsLoad = initialMessages === null;

  const apply = useCallback((action: ChatAction) => setState((current) => chatReducer(current, action)), []);

  const loadMessages = useCallback(async () => {
    const result = await getMessages(readingId);
    if (!aliveRef.current) return;
    apply(result.ok ? { type: "loaded", messages: result.data } : { type: "load_failed" });
  }, [readingId, apply]);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!needsLoad || loadStartedRef.current) return;
    loadStartedRef.current = true;
    void loadMessages();
  }, [needsLoad, loadMessages]);

  function deliver(request: FollowUpBody) {
    inFlightRef.current = true;
    void deliverFollowUp(request, {
      ask: (body) => askFollowUp(readingId, body),
      sleep,
      isActive: () => aliveRef.current,
    })
      // deliverFollowUp không ném theo thiết kế; nhánh này chỉ để nút gửi không bao giờ kẹt ở trạng thái "đang gửi".
      .catch((): ChatAction => ({ type: "failed", key: request.idempotency_key, failure: clientFailure("NETWORK_ERROR", 0) }))
      .then((action) => {
        if (!action || !aliveRef.current) return;
        apply(action);
        const crisis = crisisFromAction(action);
        if (crisis && onCrisis) onCrisis(crisis);
      })
      .finally(() => {
        inFlightRef.current = false;
      });
  }

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlightRef.current) return;
    const step = startSend(state, draft, newIdempotencyKey());
    if (!step.request) return;
    setState(step.state);
    setDraft("");
    deliver(step.request);
  }

  function retry() {
    if (inFlightRef.current) return;
    const step = startRetry(state);
    if (!step.request) return;
    setState(step.state);
    deliver(step.request);
  }

  function retryLoad() {
    setState((current) => ({ ...current, loadFailed: false }));
    void loadMessages();
  }

  const sending = state.pending?.status === "sending";
  const tooLong = draft.trim().length > FOLLOW_UP_MAX_LENGTH;

  return (
    <section aria-labelledby={titleId} data-testid="follow-up-chat" className="grid gap-4 rounded-2xl border border-line bg-surface/60 p-5 sm:p-6">
      <div className="grid gap-1">
        <h2 id={titleId} className="text-2xl text-text sm:text-3xl">
          {t.title}
        </h2>
        <p className="text-sm text-text-muted">{t.lead}</p>
      </div>

      {!state.loaded ? (
        state.loadFailed ? (
          <Alert variant="error">
            <p>{t.loadError}</p>
            <div className="mt-3">
              <Button variant="secondary" onClick={retryLoad}>
                {resultText.retry}
              </Button>
            </div>
          </Alert>
        ) : (
          <div aria-busy="true" className="grid gap-2">
            <p className="sr-only" role="status">
              {t.loading}
            </p>
            <Skeleton className="h-12 w-2/3 justify-self-end" />
            <Skeleton className="h-16 w-3/4" />
          </div>
        )
      ) : (
        <>
          {state.messages.length > 0 || state.pending ? (
            <ol aria-label={t.title} className="grid gap-3">
              {state.messages.map((message) => (
                <Bubble key={message.id} message={message} />
              ))}
              {state.pending ? <PendingBubble pending={state.pending} onRetry={retry} onDismiss={() => apply({ type: "dismiss" })} /> : null}
            </ol>
          ) : null}

          {state.crisis && !onCrisis ? <SupportScreen resources={state.crisis} headingLevel="h2" /> : null}

          {state.notCompleted ? <p className="text-sm text-text-muted">{t.notCompleted}</p> : null}

          {state.limitReached ? (
            <div data-testid="follow-up-limit" className="grid justify-items-start gap-3">
              <p className="text-sm text-text">{t.limitReached(FOLLOW_UP_LIMIT)}</p>
              <ButtonLink href="/reading/new" variant="secondary">
                {resultText.newReading}
              </ButtonLink>
            </div>
          ) : null}

          {canCompose(state) ? (
            <form onSubmit={send} className="grid gap-2" data-testid="follow-up-form">
              <p data-testid="follow-up-remaining" className="text-sm text-gold">
                {t.remaining(remainingFollowUps(state), FOLLOW_UP_LIMIT)}
              </p>
              <label htmlFor={inputId} className="text-sm text-text">
                {t.inputLabel}
              </label>
              <textarea
                id={inputId}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                maxLength={FOLLOW_UP_MAX_LENGTH}
                rows={3}
                placeholder={t.placeholder}
                aria-describedby={counterId}
                aria-invalid={tooLong || undefined}
                data-testid="follow-up-input"
                className="w-full resize-y rounded-xl border border-line-strong bg-bg px-4 py-3 text-text placeholder:text-text-muted/70 focus-visible:outline-2 focus-visible:outline-gold"
              />
              <div className="flex items-center justify-between gap-3">
                <span id={counterId} className={`text-xs tabular-nums ${tooLong ? "text-danger" : "text-text-muted"}`}>
                  {t.counter(draft.length, FOLLOW_UP_MAX_LENGTH)}
                  {tooLong ? ` · ${t.tooLong(FOLLOW_UP_MAX_LENGTH)}` : ""}
                </span>
                <Button type="submit" loading={sending} disabled={draft.trim().length === 0 || tooLong} data-testid="follow-up-send">
                  {t.send}
                </Button>
              </div>
            </form>
          ) : null}
        </>
      )}
    </section>
  );
}

function Bubble({ message }: { message: ChatMessage }) {
  if (message.role === "user") {
    return (
      <li className="flex justify-end" data-testid="follow-up-question">
        <p className="max-w-[85%] whitespace-pre-line rounded-2xl rounded-br-sm bg-surface-raised px-4 py-3 text-text [overflow-wrap:anywhere]">
          <span className="sr-only">{t.you}: </span>
          {message.content}
        </p>
      </li>
    );
  }
  return (
    <li className="flex justify-start" data-testid="follow-up-answer">
      <div className="grid max-w-[85%] gap-2 rounded-2xl rounded-bl-sm border border-line bg-surface px-4 py-3">
        <p className="whitespace-pre-line text-text [overflow-wrap:anywhere]">
          <span className="sr-only">{t.reader}: </span>
          {message.content}
        </p>
        <p className="text-xs text-text-muted">{vi.disclaimer}</p>
      </div>
    </li>
  );
}

function PendingBubble({ pending, onRetry, onDismiss }: { pending: PendingSend; onRetry: () => void; onDismiss: () => void }) {
  const copy = pending.failure ? followUpFailureCopy(pending.failure) : null;
  return (
    <>
      <li className="flex justify-end" data-testid="follow-up-question">
        <p className="max-w-[85%] whitespace-pre-line rounded-2xl rounded-br-sm bg-surface-raised px-4 py-3 text-text opacity-80 [overflow-wrap:anywhere]">
          <span className="sr-only">{t.you}: </span>
          {pending.question}
        </p>
      </li>
      <li className="flex justify-start">
        {pending.status === "sending" ? (
          <p role="status" aria-live="polite" className="rounded-2xl border border-line bg-surface px-4 py-3 text-sm text-text-muted">
            {t.sending}
          </p>
        ) : (
          <Alert variant="error" className="w-full" data-testid="follow-up-error">
            <p>{copy?.text}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {copy?.canRetry ? (
                <Button variant="secondary" onClick={onRetry} data-testid="follow-up-resend">
                  {t.resend}
                </Button>
              ) : null}
              <Button variant="ghost" onClick={onDismiss}>
                {t.dismiss}
              </Button>
            </div>
          </Alert>
        )}
      </li>
    </>
  );
}
