// Implements: FR-UI-004, FR-CONT-003 — form câu hỏi: đếm ký tự n/500, 5 chủ đề (radio), lỗi tại chỗ,
// thông báo dữ liệu + link /privacy; hợp lệ thì lưu nháp vào sessionStorage (không vào URL — R5).
"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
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
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { vi } from "@/lib/i18n/vi";

const t = vi.readingNew.form;

export type QuestionFormProps = {
  /** Nháp trước đó (vd. người dùng quay lại sửa câu hỏi). */
  defaultDraft?: ReadingDraft | null;
  /** Gọi sau khi nháp đã lưu vào sessionStorage — caller điều hướng sang bước chọn spread. */
  onSaved: (draft: ReadingDraft) => void;
};

export function QuestionForm({ defaultDraft, onSaved }: QuestionFormProps) {
  const [question, setQuestion] = useState(defaultDraft?.question ?? "");
  const [topic, setTopic] = useState<Topic>(defaultDraft?.topic ?? DEFAULT_TOPIC);
  const [submitted, setSubmitted] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const questionRef = useRef<HTMLTextAreaElement>(null);
  const ids = useId();
  const hintId = `${ids}-hint`;
  const counterId = `${ids}-counter`;
  const errorId = `${ids}-error`;

  // Form chỉ xuất hiện sau khi người dùng bấm ở bước chuẩn bị: đưa focus tới tiêu đề để trình đọc màn hình
  // đọc bước mới, không bật bàn phím ảo trên di động.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const validation = validateDraft({ question, topic });
  const errors = validation.ok ? {} : validation.errors;
  // "Quá dài" báo ngay khi gõ; rỗng/quá ngắn chỉ báo sau lần bấm tiếp tục đầu tiên.
  const shownQuestionError =
    errors.question && (submitted || errors.question === "too_long") ? errors.question : undefined;
  const shownTopicError = submitted && errors.topic ? t.errors.topic : undefined;
  const length = questionLength(question);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (!validation.ok) {
      questionRef.current?.focus();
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
            onChange={(event) => setQuestion(event.target.value)}
            aria-invalid={shownQuestionError ? true : undefined}
            aria-describedby={[hintId, counterId, shownQuestionError ? errorId : ""].filter(Boolean).join(" ")}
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

        <p className="rounded-xl border border-line bg-surface/60 p-4 text-sm text-text-muted">
          {t.notice}{" "}
          <Link href="/privacy" className="text-crystal underline hover:text-text">
            {t.privacyLink}
          </Link>
        </p>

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
