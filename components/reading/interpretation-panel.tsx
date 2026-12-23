// Implements: FR-UI-007, FR-UI-008, FR-UI-010, FR-UI-011, FR-HIST-008, FR-READ-012 — phần client của trang kết quả.
// Reading COMPLETED (từ server) hiển thị luận giải đã lưu, không gọi interpret (BR12, R6). PENDING/INTERPRETING: tự
// gọi interpret đúng một lần khi mở trang (runner chặn lần hai, kể cả StrictMode), 202 ⇒ poll. FAILED: mở trang chỉ
// hiện lỗi + "Thử lại" — không request nào tới khi người dùng bấm (R6). Lá bài luôn hiện ngay — AI không bao giờ chặn
// lá. Lỗi ⇒ thông báo + "Thử lại" trên cùng reading (R7).
// 422 CRISIS_DETECTED / BLOCKED_SAFETY ⇒ chỉ màn hình hỗ trợ, không lá bài (R4). Ô hỏi tiếp chỉ hiện khi đã có luận giải.
"use client";

import { useEffect, useRef, useState } from "react";
import { getReading, interpretReading, type ChatMessage, type ReadingDetail } from "@/components/reading/api-client";
import { FollowUpChat } from "@/components/reading/follow-up-chat";
import {
  createInterpretRunner,
  initialInterpretView,
  interpretFailureCopy,
  type InterpretRunner,
  type InterpretView,
} from "@/components/reading/interpretation-state";
import { ReadingView, type AnalysisDisplay } from "@/components/reading/reading-view";
import { SupportScreen } from "@/components/reading/support-screen";
import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { resultText as t } from "@/lib/i18n/result";

export type InterpretationPanelProps = {
  /** Reading của owner, đã đọc ở server (owner check theo session — R9). */
  reading: ReadingDetail;
  /** Hội thoại đã lưu (server đọc khi reading COMPLETED); `null` ⇒ ô hỏi tiếp tự tải khi luận giải xong. */
  initialMessages?: ChatMessage[] | null;
};

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

function toAnalysis(view: InterpretView): AnalysisDisplay {
  if (view.kind === "ready") return { kind: "ready", interpretation: view.interpretation };
  if (view.kind === "loading") return { kind: "loading" };
  return { kind: "none" };
}

export function InterpretationPanel({ reading, initialMessages = null }: InterpretationPanelProps) {
  const [view, setView] = useState<InterpretView>(() => initialInterpretView(reading));
  const aliveRef = useRef(false);
  // Một runner cho mỗi lần mount (owned-reading gắn `key = reading.id`): giữ khoá chạy và số lần thử.
  const runnerRef = useRef<InterpretRunner | null>(null);

  useEffect(() => {
    aliveRef.current = true;
    runnerRef.current ??= createInterpretRunner(reading, {
      interpret: (key) => interpretReading(reading.id, key),
      fetchReading: () => getReading(reading.id),
      sleep,
      now: () => Date.now(),
      isActive: () => aliveRef.current,
    });
    // Chỉ PENDING/INTERPRETING mới gọi, và chỉ lần đầu (effect chạy lại ⇒ `null`); FAILED chờ người dùng bấm.
    void runnerRef.current.autoStart().then((next) => {
      if (next && aliveRef.current) setView(next);
    });
    return () => {
      aliveRef.current = false;
    };
  }, [reading]);

  function retry() {
    const runner = runnerRef.current;
    if (!runner || runner.isRunning()) return;
    setView({ kind: "loading" });
    void runner.retry().then((next) => {
      if (next && aliveRef.current) setView(next);
    });
  }

  if (view.kind === "crisis") return <SupportScreen resources={view.resources} />;

  return (
    <ReadingView
      reading={reading}
      analysis={toAnalysis(view)}
      status={<InterpretStatus view={view} onRetry={retry} />}
      followUp={view.kind === "ready" ? <FollowUpChat readingId={reading.id} initialMessages={initialMessages} /> : null}
    />
  );
}

function InterpretStatus({ view, onRetry }: { view: InterpretView; onRetry: () => void }) {
  const loading = view.kind === "loading";
  const message = loading ? t.status.interpreting : view.kind === "ready" ? t.status.ready : t.status.stopped;
  return (
    <div className="grid gap-3">
      <p
        role="status"
        aria-live="polite"
        data-testid="interpretation-status"
        className={loading ? "rounded-xl border border-crystal/40 bg-surface/60 p-4 text-sm text-text" : "sr-only"}
      >
        {message}
      </p>
      {view.kind === "failed" || view.kind === "unavailable" ? <InterpretNotice view={view} onRetry={onRetry} /> : null}
    </div>
  );
}

function InterpretNotice({ view, onRetry }: { view: InterpretView; onRetry: () => void }) {
  const copy = interpretFailureCopy(view);
  const canRetry = view.kind === "failed" && view.canRetry;
  const variant = view.kind === "unavailable" ? "info" : view.kind === "failed" && !view.canRetry ? "warning" : "error";
  return (
    <Alert variant={variant} title={copy.title} data-testid="interpretation-error">
      <p>{copy.body}</p>
      {copy.detail ? <p className="mt-1 text-text-muted">{copy.detail}</p> : null}
      {view.kind === "failed" ? (
        <div className="mt-3">
          {canRetry ? (
            <Button variant="secondary" onClick={onRetry} data-testid="interpret-retry">
              {t.retry}
            </Button>
          ) : (
            <ButtonLink href="/reading/new" variant="secondary">
              {t.newReading}
            </ButtonLink>
          )}
        </div>
      ) : null}
    </Alert>
  );
}
