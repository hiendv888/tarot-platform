// Implements: FR-UI-007, FR-UI-008, FR-UI-010, FR-UI-011, FR-HIST-008, FR-READ-012, FR-UI-014, FR-UI-016 — phần client
// của trang kết quả.
// Reading COMPLETED (từ server) hiển thị luận giải đã lưu, không gọi interpret (BR12, R6). PENDING/INTERPRETING: tự
// gọi interpret đúng một lần khi mở trang (runner chặn lần hai, kể cả StrictMode), 202 ⇒ poll. FAILED: mở trang chỉ
// hiện lỗi + "Thử lại" — không request nào tới khi người dùng bấm (R6). Lá bài luôn hiện ngay — AI không bao giờ chặn
// lá. Lỗi ⇒ thông báo + "Thử lại" trên cùng reading (R7).
// 422 CRISIS_DETECTED (interpret hoặc follow-up) / BLOCKED_SAFETY ⇒ cả view thay bằng màn hình hỗ trợ, không lá bài
// (R4, FR-UI-011). Ô hỏi tiếp và nút "Nghe luận giải" (FR-UI-016) chỉ hiện khi đã có luận giải; spread chuyên sâu báo
// thời gian chờ dài hơn (FR-UI-014).
"use client";

import { useEffect, useRef, useState } from "react";
import {
  getReading,
  interpretReading,
  type ChatMessage,
  type ReadingDetail,
  type SupportLink,
} from "@/components/reading/api-client";
import { FollowUpChat } from "@/components/reading/follow-up-chat";
import {
  createInterpretRunner,
  initialInterpretView,
  interpretFailureCopy,
  type InterpretRunner,
  type InterpretView,
} from "@/components/reading/interpretation-state";
import { ReadAloud } from "@/components/reading/read-aloud";
import { readAloudSections } from "@/components/reading/read-aloud-sections";
import { ReadingView, type AnalysisDisplay } from "@/components/reading/reading-view";
import { interpretingMessage } from "@/components/reading/spread-display";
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

  return (
    <InterpretationPanelView
      reading={reading}
      view={view}
      initialMessages={initialMessages}
      onRetry={retry}
      onFollowUpCrisis={(resources) => setView({ kind: "crisis", resources })}
    />
  );
}

export type InterpretationPanelViewProps = {
  reading: ReadingDetail;
  view: InterpretView;
  initialMessages: ChatMessage[] | null;
  onRetry: () => void;
  /** Follow-up trả 422 CRISIS_DETECTED: thay cả view (lá, luận giải, chat) bằng màn hình hỗ trợ (FR-UI-011). */
  onFollowUpCrisis: (resources: SupportLink[]) => void;
};

/** Phần hiển thị thuần của trang kết quả theo `view` — không state, render được bằng react-dom/server. */
export function InterpretationPanelView({
  reading,
  view,
  initialMessages,
  onRetry,
  onFollowUpCrisis,
}: InterpretationPanelViewProps) {
  // Khủng hoảng (interpret 422, reading BLOCKED_SAFETY hoặc follow-up 422): chỉ màn hình hỗ trợ, không lá bài (R4).
  if (view.kind === "crisis") return <SupportScreen resources={view.resources} />;
  return (
    <ReadingView
      reading={reading}
      analysis={toAnalysis(view)}
      status={<InterpretStatus view={view} interpretingText={interpretingMessage(reading.spread_type)} onRetry={onRetry} />}
      readAloud={
        view.kind === "ready" ? <ReadAloud sections={readAloudSections(reading.cards, view.interpretation)} /> : null
      }
      followUp={
        view.kind === "ready" ? (
          <FollowUpChat readingId={reading.id} initialMessages={initialMessages} onCrisis={onFollowUpCrisis} />
        ) : null
      }
    />
  );
}

function InterpretStatus({
  view,
  interpretingText,
  onRetry,
}: {
  view: InterpretView;
  /** Câu chờ theo spread — spread chuyên sâu báo có thể tới một phút. */
  interpretingText: string;
  onRetry: () => void;
}) {
  const loading = view.kind === "loading";
  const message = loading ? interpretingText : view.kind === "ready" ? t.status.ready : t.status.stopped;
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
