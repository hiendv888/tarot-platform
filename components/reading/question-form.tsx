// Implements: FR-UI-004, FR-UI-012, FR-READ-020 — form câu hỏi: đếm ký tự n/500, 5 chủ đề (radio), lỗi tại chỗ; câu hỏi
// mẫu theo chủ đề (bấm để điền), ô bối cảnh tuỳ chọn n/500, gợi ý câu hỏi mở không chặn; hợp lệ thì lưu nháp (câu hỏi,
// chủ đề, bối cảnh) vào sessionStorage (không vào URL — R5). Không có thông báo dữ liệu dưới form (INPUT 2026-12-23).
"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  CONTEXT_MAX_LENGTH,
  DEFAULT_TOPIC,
  QUESTION_MAX_LENGTH,
  TOPICS,
  browserSessionStorage,
  questionLength,
  saveDraft,
  validateDraft,
  type ReadingDraft,
  type Topic,
} from "@/components/reading/draft";
import { openQuestionHint, sampleQuestionsFor } from "@/components/reading/question-helper";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { vi } from "@/lib/i18n/vi";

const t = vi.readingNew.form;

/**
 * Gợi ý câu hỏi mở chỉ cập nhật khi người dùng ngừng gõ một nhịp, không nhấp nháy theo từng phím. Không cập nhật lúc
 * rời ô: gợi ý xuất hiện đúng lúc bấm (mousedown làm ô câu hỏi mất focus) sẽ đẩy nút bên dưới đi chỗ khác và cú bấm
 * vào câu hỏi mẫu hay nút "Tiếp tục" bị trượt.
 */
export const OPEN_HINT_DELAY_MS = 800;

export type QuestionFormProps = {
  /** Nháp trước đó (vd. người dùng quay lại sửa câu hỏi). */
  defaultDraft?: ReadingDraft | null;
  /** Gọi sau khi nháp đã lưu vào sessionStorage — caller điều hướng sang bước chọn spread. */
  onSaved: (draft: ReadingDraft) => void;
};

export function QuestionForm({ defaultDraft, onSaved }: QuestionFormProps) {
  const [question, setQuestion] = useState(defaultDraft?.question ?? "");
  const [topic, setTopic] = useState<Topic>(defaultDraft?.topic ?? DEFAULT_TOPIC);
  const [context, setContext] = useState(defaultDraft?.context ?? "");
  // Câu hỏi "đã gõ xong" dùng cho gợi ý câu hỏi mở (FR-UI-012).
  const [settledQuestion, setSettledQuestion] = useState(defaultDraft?.question ?? "");
  const [sampleFilled, setSampleFilled] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const questionRef = useRef<HTMLTextAreaElement>(null);
  const contextRef = useRef<HTMLTextAreaElement>(null);
  const ids = useId();
  const hintId = `${ids}-hint`;
  const counterId = `${ids}-counter`;
  const errorId = `${ids}-error`;
  const openHintId = `${ids}-open-hint`;
  const samplesLabelId = `${ids}-samples`;
  const contextHintId = `${ids}-context-hint`;
  const contextCounterId = `${ids}-context-counter`;
  const contextErrorId = `${ids}-context-error`;

  // Form chỉ xuất hiện sau khi người dùng bấm ở bước chuẩn bị: đưa focus tới tiêu đề để trình đọc màn hình
  // đọc bước mới, không bật bàn phím ảo trên di động.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    if (settledQuestion === question) return;
    const timer = window.setTimeout(() => setSettledQuestion(question), OPEN_HINT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [question, settledQuestion]);

  const validation = validateDraft({ question, topic, context });
  const errors = validation.ok ? {} : validation.errors;
  // "Quá dài" báo ngay khi gõ; rỗng/quá ngắn chỉ báo sau lần bấm tiếp tục đầu tiên.
  const shownQuestionError =
    errors.question && (submitted || errors.question === "too_long") ? errors.question : undefined;
  const shownTopicError = submitted && errors.topic ? t.errors.topic : undefined;
  const shownContextError = errors.context ? t.errors.contextTooLong : undefined;
  const length = questionLength(question);
  const contextLength = questionLength(context);
  const openHint = openQuestionHint(settledQuestion);

  function fillSample(sample: string) {
    setQuestion(sample);
    setSettledQuestion(sample);
    setSampleFilled(true);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (!validation.ok) {
      (validation.errors.question || !validation.errors.context ? questionRef : contextRef).current?.focus();
      return;
    }
    if (!saveDraft(browserSessionStorage(), validation.draft)) {
      setStorageFailed(true);
      return;
    }
    setStorageFailed(false);
    setSaving(true);
    onSaved(validation.draft);
  }

  return (
    <section aria-labelledby={`${ids}-title`} className="mx-auto w-full max-w-xl px-4 py-8 sm:py-12">
      <h1 id={`${ids}-title`} ref={headingRef} tabIndex={-1} className="text-3xl text-text focus:outline-none sm:text-4xl">
        {t.title}
      </h1>
      <p className="mt-2 text-text-muted">{t.lead}</p>

      <form noValidate onSubmit={handleSubmit} className="mt-8 grid gap-6">
        <div className="grid gap-2">
          <label htmlFor="question" className="text-sm font-medium text-text">
            {t.questionLabel}
          </label>
          {/* Không đặt `name`: nếu form bị submit trước khi JS chạy, câu hỏi không thể lọt vào URL. */}
          <textarea
            id="question"
            ref={questionRef}
            rows={4}
            value={question}
            onChange={(event) => {
              setQuestion(event.target.value);
              setSampleFilled(false);
            }}
            aria-invalid={shownQuestionError ? true : undefined}
            aria-describedby={[hintId, counterId, openHint ? openHintId : "", shownQuestionError ? errorId : ""]
              .filter(Boolean)
              .join(" ")}
            autoComplete="off"
            className="w-full resize-y rounded-xl border border-line-strong bg-bg/60 p-3 text-base text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold aria-invalid:border-danger"
          />
          <div className="flex items-start justify-between gap-4 text-sm">
            <p id={hintId} className="text-text-muted">
              {t.questionHint}
            </p>
            <p
              id={counterId}
              className={`shrink-0 tabular-nums ${length > QUESTION_MAX_LENGTH ? "text-danger" : "text-text-muted"}`}
            >
              {length}/{QUESTION_MAX_LENGTH}
              <span className="sr-only"> ký tự</span>
            </p>
          </div>
          {shownQuestionError ? (
            <p id={errorId} role="alert" className="text-sm text-danger">
              {t.errors[shownQuestionError]}
            </p>
          ) : null}
          {/* Vùng live luôn có mặt để trình đọc màn hình đọc gợi ý khi nó xuất hiện. Chỉ là gợi ý: không chặn tiếp tục. */}
          <p id={openHintId} data-open-question-hint="" aria-live="polite" className="text-sm text-crystal">
            {openHint ? t.openHint[openHint] : null}
          </p>
        </div>

        <fieldset className="grid gap-3">
          <legend className="mb-3 text-sm font-medium text-text">{t.topicLegend}</legend>
          <div className="flex flex-wrap gap-2">
            {TOPICS.map((value) => (
              <label
                key={value}
                className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-line-strong px-4 text-sm text-text-muted transition-colors hover:text-text has-checked:border-crystal has-checked:bg-surface-raised has-checked:text-text has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-gold"
              >
                <input
                  type="radio"
                  name="topic"
                  value={value}
                  checked={topic === value}
                  onChange={() => setTopic(value)}
                  className="peer sr-only"
                />
                <span aria-hidden="true" className="hidden text-crystal peer-checked:inline">
                  ✓
                </span>
                {vi.topics[value]}
              </label>
            ))}
          </div>
          {shownTopicError ? (
            <p role="alert" className="text-sm text-danger">
              {shownTopicError}
            </p>
          ) : null}
        </fieldset>

        <div className="grid gap-2">
          <p id={samplesLabelId} className="text-sm font-medium text-text">
            {t.samplesLabel(vi.topics[topic])}
          </p>
          <div role="group" aria-labelledby={samplesLabelId} className="grid gap-2">
            {sampleQuestionsFor(topic).map((sample) => (
              <button
                key={sample}
                type="button"
                data-sample-question=""
                onClick={() => fillSample(sample)}
                className="min-h-11 w-full rounded-xl border border-line-strong px-4 py-2 text-left text-sm text-text-muted transition-colors hover:border-crystal hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
              >
                {sample}
              </button>
            ))}
          </div>
          <p aria-live="polite" className="sr-only">
            {sampleFilled ? t.sampleFilled : null}
          </p>
        </div>

        <div className="grid gap-2">
          <label htmlFor="context" className="text-sm font-medium text-text">
            {t.contextLabel}
          </label>
          {/* Như câu hỏi: không đặt `name`, bối cảnh không thể lọt vào URL (R5). */}
          <textarea
            id="context"
            ref={contextRef}
            rows={3}
            value={context}
            maxLength={CONTEXT_MAX_LENGTH}
            onChange={(event) => setContext(event.target.value)}
            aria-invalid={shownContextError ? true : undefined}
            aria-describedby={[contextHintId, contextCounterId, shownContextError ? contextErrorId : ""]
              .filter(Boolean)
              .join(" ")}
            autoComplete="off"
            className="w-full resize-y rounded-xl border border-line-strong bg-bg/60 p-3 text-base text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold aria-invalid:border-danger"
          />
          <div className="flex items-start justify-between gap-4 text-sm">
            <p id={contextHintId} className="text-text-muted">
              {t.contextHint}
            </p>
            <p
              id={contextCounterId}
              className={`shrink-0 tabular-nums ${contextLength > CONTEXT_MAX_LENGTH ? "text-danger" : "text-text-muted"}`}
            >
              {contextLength}/{CONTEXT_MAX_LENGTH}
              <span className="sr-only"> ký tự</span>
            </p>
          </div>
          {shownContextError ? (
            <p id={contextErrorId} role="alert" className="text-sm text-danger">
              {shownContextError}
            </p>
          ) : null}
        </div>

        {storageFailed ? <Alert variant="error">{t.errors.storage}</Alert> : null}

        <div>
          <Button type="submit" size="lg" loading={saving} className="w-full sm:w-auto">
            {t.submit}
          </Button>
        </div>
      </form>
    </section>
  );
}
