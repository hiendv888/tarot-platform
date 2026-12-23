// Implements: FR-UI-005, FR-UI-006, FR-UI-009, FR-UI-011 — luồng /reading/spread: chọn spread → bộ lá úp → chọn đủ
// N lá → MỘT request POST /api/v1/readings → lật lần lượt các lá server trả → tự chuyển tới /reading/result/{id} sau
// một nhịp dừng ngắn ("Xem luận giải" vẫn là link dự phòng).
// R1: UI chỉ gửi {question, topic, spread_type}; lá thứ k người dùng bấm hiển thị lá display_order k của server.
// 422 CRISIS_DETECTED ⇒ màn hình hỗ trợ (không lá bài). Câu hỏi chỉ là text, không log, không vào URL (R5).
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { preload } from "react-dom";
import { useReducedMotion } from "@/components/motion/use-reduced-motion";
import {
  clientFailure,
  createReading,
  crisisResourcesFrom,
  type ApiFailure,
  type CreateReadingBody,
  type ReadingCard,
  type SupportLink,
} from "@/components/reading/api-client";
import { browserSessionStorage, clearDraft, type ReadingDraft } from "@/components/reading/draft";
import { describeFailure } from "@/components/reading/failure-copy";
import { scheduleResultRedirect } from "@/components/reading/reveal-redirect";
import {
  applyPick,
  createRequestGate,
  initSelection,
  mapPicksToCards,
  type DrawnSlot,
  type RequestGate,
  type SelectionState,
} from "@/components/reading/selection";
import { SupportScreen } from "@/components/reading/support-screen";
import { useStoredDraft } from "@/components/reading/use-stored-draft";
import { CardFlip } from "@/components/tarot/card-flip";
import { FACE_DOWN_DECK_SIZE, revealSchedule } from "@/components/tarot/deck-layout";
import { CardBack, orientationLabel } from "@/components/tarot/tarot-card";
import { TarotDeck } from "@/components/tarot/tarot-deck";
import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { readingSpreadText as t } from "@/lib/i18n/reading";
import { vi } from "@/lib/i18n/vi";
import { SPREAD_CONFIG, SPREAD_TYPES, type SpreadType } from "@/modules/reading/spread-config";

export const QUESTION_STEP_PATH = "/reading/new";

export function resultPath(readingId: string): string {
  return `/reading/result/${encodeURIComponent(readingId)}`;
}

type Phase =
  | { kind: "choose" }
  | { kind: "pick"; spread: SpreadType }
  | { kind: "reveal"; spread: SpreadType; readingId: string; slots: DrawnSlot[] }
  | { kind: "crisis"; resources: SupportLink[] };

export function SpreadFlow() {
  const storedDraft = useStoredDraft();
  const reducedMotion = useReducedMotion();
  const [phase, setPhase] = useState<Phase>({ kind: "choose" });
  const [selection, setSelection] = useState<SelectionState | null>(null);
  // Nháp đã gửi đi: giữ lại để hiển thị sau khi sessionStorage được xoá.
  const [sentDraft, setSentDraft] = useState<ReadingDraft | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const [skipped, setSkipped] = useState(false);
  // Chỉ chuyển focus tới tiêu đề khi người dùng đã chuyển bước (không cướp focus lúc tải trang).
  const [focusSteps, setFocusSteps] = useState(false);

  // Ref (không phải state): cập nhật đồng bộ, nên nhiều lần bấm trong cùng một frame vẫn thấy giá trị mới.
  const selectionRef = useRef<SelectionState | null>(null);
  const gateRef = useRef<RequestGate | null>(null);
  const lastBodyRef = useRef<CreateReadingBody | null>(null);

  const draft = sentDraft ?? storedDraft;
  const instant = reducedMotion || skipped;

  function chooseSpread(spread: SpreadType) {
    const initial = initSelection(SPREAD_CONFIG[spread].cardCount, FACE_DOWN_DECK_SIZE);
    selectionRef.current = initial;
    setSelection(initial);
    setFailure(null);
    setFocusSteps(true);
    setPhase({ kind: "pick", spread });
  }

  function backToChoose() {
    if (selectionRef.current?.locked) return;
    selectionRef.current = null;
    setSelection(null);
    setFocusSteps(true);
    setPhase({ kind: "choose" });
  }

  function pickCard(index: number) {
    const current = selectionRef.current;
    if (!current || phase.kind !== "pick" || !draft) return;
    const step = applyPick(current, index);
    if (step.state === current) return;
    selectionRef.current = step.state;
    setSelection(step.state);
    if (step.shouldSend) {
      send({ question: draft.question, topic: draft.topic, spread_type: phase.spread, context: draft.context });
    }
  }

  function send(body: CreateReadingBody) {
    gateRef.current ??= createRequestGate();
    const gate = gateRef.current;
    if (!gate.tryStart()) return;
    lastBodyRef.current = body;
    setSentDraft({ question: body.question, topic: body.topic, context: body.context ?? "" });
    setRequesting(true);
    setFailure(null);
    // createReading không ném theo thiết kế; nhánh catch chỉ để khoá không bao giờ kẹt ở trạng thái "đang gửi".
    void createReading(body)
      .catch(() => clientFailure("NETWORK_ERROR", 0))
      .then((result) => {
      gate.finish();
      setRequesting(false);
      if (result.ok) {
        const picks = selectionRef.current?.picks ?? [];
        const slots = result.reading.spread_type === body.spread_type ? mapPicksToCards(picks, result.reading.cards) : null;
        if (!slots) {
          setFailure(clientFailure("INVALID_RESPONSE", 201));
          return;
        }
        // Reading đã được tạo: nháp không còn dùng; tải sẵn ảnh lớn của các lá sắp lật.
        clearDraft(browserSessionStorage());
        for (const slot of slots) preload(slot.card.image, { as: "image", fetchPriority: "high" });
        setFocusSteps(true);
        setPhase({ kind: "reveal", spread: body.spread_type, readingId: result.reading.id, slots });
        return;
      }
      if (result.code === "CRISIS_DETECTED") {
        clearDraft(browserSessionStorage());
        setPhase({ kind: "crisis", resources: crisisResourcesFrom(result.details) });
        return;
      }
      setFailure(result);
    });
  }

  function retry() {
    const body = lastBodyRef.current;
    if (body) send(body);
  }

  if (phase.kind === "crisis") return <SupportScreen resources={phase.resources} />;

  if (phase.kind === "reveal" && draft) {
    return (
      <RevealStep
        key={phase.readingId}
        draft={draft}
        readingId={phase.readingId}
        slots={phase.slots}
        instant={instant}
        onSkip={() => setSkipped(true)}
        focusOnMount={focusSteps}
      />
    );
  }

  if (draft === undefined) return <LoadingState />;
  if (draft === null) return <NoDraft />;

  if (phase.kind === "pick" && selection) {
    return (
      <PickStep
        spread={phase.spread}
        draft={draft}
        selection={selection}
        requesting={requesting}
        failure={failure}
        instant={instant}
        focusOnMount={focusSteps}
        onPick={pickCard}
        onRetry={retry}
        onBack={backToChoose}
        onSkip={() => setSkipped(true)}
      />
    );
  }

  return <ChooseStep draft={draft} focusOnMount={focusSteps} onChoose={chooseSpread} />;
}

function StepSection({ titleId, children, wide = false }: { titleId: string; children: ReactNode; wide?: boolean }) {
  return (
    <section
      aria-labelledby={titleId}
      className={`mx-auto grid w-full gap-6 px-4 py-8 sm:py-12 ${wide ? "max-w-4xl" : "max-w-2xl"}`}
    >
      {children}
    </section>
  );
}

function StepHeading({ id, focusOnMount, children }: { id: string; focusOnMount: boolean; children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusOnMount) ref.current?.focus();
  }, [focusOnMount]);
  return (
    <h1 id={id} ref={ref} tabIndex={-1} className="text-3xl text-text focus:outline-none sm:text-4xl">
      {children}
    </h1>
  );
}

/** Implements: FR-UI-012 — nhắc lại câu hỏi, bối cảnh (nếu có) và chủ đề của nháp; chỉ render dạng text (R11). */
export function QuestionSummary({ draft }: { draft: ReadingDraft }) {
  return (
    <dl className="grid gap-3 rounded-xl border border-line bg-surface/60 p-4 text-sm">
      <div>
        <dt className="text-text-muted">{t.summary.question}</dt>
        <dd className="mt-1 text-base whitespace-pre-line text-text [overflow-wrap:anywhere]">{draft.question}</dd>
      </div>
      {draft.context ? (
        <div>
          <dt className="text-text-muted">{t.summary.context}</dt>
          <dd className="mt-1 whitespace-pre-line text-text [overflow-wrap:anywhere]">{draft.context}</dd>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <dt className="text-text-muted">{t.summary.topic}:</dt>
        <dd className="rounded-full border border-crystal/60 px-3 py-0.5 text-text">{vi.topics[draft.topic]}</dd>
      </div>
    </dl>
  );
}

function LoadingState() {
  return (
    <section aria-busy="true" className="mx-auto grid w-full max-w-2xl gap-4 px-4 py-8 sm:py-12">
      <p className="sr-only">{t.loading}</p>
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="h-24 w-full" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Skeleton className="h-40" />
        <Skeleton className="h-40" />
      </div>
    </section>
  );
}

function NoDraft() {
  return (
    <section aria-labelledby="no-draft-title" className="mx-auto grid w-full max-w-md gap-4 px-4 py-12 text-center">
      <h1 id="no-draft-title" className="text-3xl text-text">
        {t.noDraft.title}
      </h1>
      <p className="text-text-muted">{t.noDraft.body}</p>
      <div>
        <ButtonLink href={QUESTION_STEP_PATH} size="lg">
          {t.noDraft.cta}
        </ButtonLink>
      </div>
    </section>
  );
}

function ChooseStep({
  draft,
  focusOnMount,
  onChoose,
}: {
  draft: ReadingDraft;
  focusOnMount: boolean;
  onChoose: (spread: SpreadType) => void;
}) {
  const titleId = useId();
  return (
    <StepSection titleId={titleId}>
      <div className="grid gap-2">
        <StepHeading id={titleId} focusOnMount={focusOnMount}>
          {t.choose.title}
        </StepHeading>
        <p className="text-text-muted">{t.choose.lead}</p>
      </div>
      <div className="grid gap-2">
        <QuestionSummary draft={draft} />
        <Link href={QUESTION_STEP_PATH} className="justify-self-start text-sm text-crystal underline hover:text-text">
          {t.summary.edit}
        </Link>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2">
        {SPREAD_TYPES.map((type) => {
          const config = SPREAD_CONFIG[type];
          return (
            <li key={type}>
              <button
                type="button"
                onClick={() => onChoose(type)}
                className="grid h-full w-full gap-3 rounded-2xl border border-line bg-surface p-5 text-left text-text transition-colors hover:border-gold/70 hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-gold sm:p-6"
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span className="font-heading text-2xl font-semibold">{vi.spreads[type].name}</span>
                  <span className="text-sm text-gold">{t.choose.cardCount(config.cardCount)}</span>
                </span>
                <span className="text-sm text-text-muted">{vi.spreads[type].description}</span>
                <span className="flex flex-wrap gap-2">
                  {config.positions.map((position) => (
                    <span key={position.key} className="rounded-full border border-line-strong px-3 py-0.5 text-xs text-text">
                      {vi.positions[position.key]}
                    </span>
                  ))}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </StepSection>
  );
}

type PickStepProps = {
  spread: SpreadType;
  draft: ReadingDraft;
  selection: SelectionState;
  requesting: boolean;
  failure: ApiFailure | null;
  instant: boolean;
  focusOnMount: boolean;
  onPick: (index: number) => void;
  onRetry: () => void;
  onBack: () => void;
  onSkip: () => void;
};

function PickStep({
  spread,
  draft,
  selection,
  requesting,
  failure,
  instant,
  focusOnMount,
  onPick,
  onRetry,
  onBack,
  onSkip,
}: PickStepProps) {
  const titleId = useId();
  const positions = SPREAD_CONFIG[spread].positions;
  const status = requesting ? t.pick.drawing : t.pick.progress(selection.picks.length, selection.required);
  return (
    <StepSection titleId={titleId} wide>
      <div className="grid gap-2">
        <StepHeading id={titleId} focusOnMount={focusOnMount}>
          {t.pick.title}
        </StepHeading>
        <p className="text-text-muted">{t.pick.lead(selection.required)}</p>
      </div>
      <QuestionSummary draft={draft} />

      <ol
        aria-label={t.pick.slotsLabel}
        className={`mx-auto grid w-full gap-3 ${positions.length === 1 ? "max-w-28 grid-cols-1" : "max-w-72 grid-cols-3"}`}
      >
        {positions.map((position, k) => {
          const deckIndex = selection.picks[k];
          return (
            <li key={position.key} className="grid justify-items-center gap-1 text-center">
              <span className="text-xs text-text-muted sm:text-sm">{vi.positions[position.key]}</span>
              {deckIndex === undefined ? (
                <span aria-hidden="true" className="block aspect-[7/12] w-full rounded-lg border border-dashed border-line-strong" />
              ) : (
                <CardBack sizes="96px" />
              )}
              <span className="text-xs text-text">
                {deckIndex === undefined ? t.pick.empty : t.pick.cardLabel(deckIndex + 1)}
              </span>
            </li>
          );
        })}
      </ol>

      <p role="status" aria-live="polite" className="text-center text-sm font-medium text-text">
        {status}
      </p>

      {failure ? <FailureNotice failure={failure} retrying={requesting} onRetry={onRetry} /> : null}

      <div className="flex flex-wrap items-center justify-center gap-2">
        {selection.locked ? null : (
          <Button variant="ghost" onClick={onBack}>
            {t.pick.changeSpread}
          </Button>
        )}
        {instant ? null : (
          <Button variant="ghost" onClick={onSkip}>
            {t.skipAnimation}
          </Button>
        )}
      </div>

      <TarotDeck
        // Bỏ qua hiệu ứng giữa chừng: mount lại bộ bài ở trạng thái cuối, không chạy tiếp animation xuất hiện.
        key={instant ? "static" : "animated"}
        size={selection.deckSize}
        picks={selection.picks}
        locked={selection.locked}
        busy={requesting}
        animateIntro={!instant}
        onPick={onPick}
      />
    </StepSection>
  );
}

function FailureNotice({ failure, retrying, onRetry }: { failure: ApiFailure; retrying: boolean; onRetry: () => void }) {
  const copy = describeFailure(failure);
  return (
    <Alert variant="error" title={copy.title}>
      <p>{copy.body}</p>
      {copy.detail ? <p className="mt-1 text-text-muted">{copy.detail}</p> : null}
      <div className="mt-3">
        {copy.action === "retry" ? (
          <Button variant="secondary" loading={retrying} onClick={onRetry}>
            {t.errors.retry}
          </Button>
        ) : (
          <ButtonLink href={QUESTION_STEP_PATH} variant="secondary">
            {t.errors.validation.cta}
          </ButtonLink>
        )}
      </div>
    </Alert>
  );
}

function positionText(card: ReadingCard): string {
  if (card.position_label) return card.position_label;
  return card.position in vi.positions ? vi.positions[card.position as keyof typeof vi.positions] : card.position;
}

type RevealStepProps = {
  draft: ReadingDraft;
  readingId: string;
  slots: DrawnSlot[];
  instant: boolean;
  focusOnMount: boolean;
  onSkip: () => void;
};

function RevealStep({ draft, readingId, slots, instant, focusOnMount, onSkip }: RevealStepProps) {
  const titleId = useId();
  const router = useRouter();
  const [flippedCount, setFlippedCount] = useState(0);
  const [finished, setFinished] = useState(false);
  const ctaRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (instant) return;
    const { startsAtMs, doneAtMs } = revealSchedule(slots.length);
    const timers = startsAtMs.map((at, k) => window.setTimeout(() => setFlippedCount((n) => Math.max(n, k + 1)), at));
    timers.push(window.setTimeout(() => setFinished(true), doneAtMs));
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [instant, slots.length]);

  const shown = instant ? slots.length : flippedCount;
  const done = instant || finished;

  // Lật xong ⇒ tự chuyển tới trang kết quả (trang đó gọi interpret), không để reading nằm ở PENDING nếu người dùng
  // không bấm "Xem luận giải". Huỷ hẹn giờ khi bước này unmount (đã bấm link, rời trang).
  useEffect(
    () => scheduleResultRedirect({ done, instant, navigate: () => router.push(resultPath(readingId)) }),
    [done, instant, readingId, router],
  );

  // Nút "Bỏ qua hiệu ứng" biến mất khi lật xong: nếu nó đang giữ focus thì chuyển focus sang nút xem luận giải.
  useEffect(() => {
    if (done && (document.activeElement === null || document.activeElement === document.body)) {
      ctaRef.current?.focus();
    }
  }, [done]);

  return (
    <StepSection titleId={titleId} wide>
      <div className="grid gap-2">
        <StepHeading id={titleId} focusOnMount={focusOnMount}>
          {t.reveal.title}
        </StepHeading>
      </div>
      <QuestionSummary draft={draft} />

      <ol
        className={`mx-auto grid w-full gap-3 sm:gap-6 ${slots.length === 1 ? "max-w-52 grid-cols-1" : "max-w-2xl grid-cols-3"}`}
      >
        {slots.map(({ card }, k) => {
          const position = positionText(card);
          const revealed = k < shown;
          return (
            <li key={card.display_order} className="grid content-start justify-items-center gap-2 text-center">
              <span className="text-xs font-medium text-text-muted sm:text-sm">{position}</span>
              <CardFlip
                card={card}
                flipped={revealed}
                instant={instant}
                positionLabel={position}
                className="w-full"
                sizes="(min-width: 640px) 200px, 30vw"
              />
              {revealed ? (
                <span className="grid gap-0.5">
                  <span className="text-sm font-semibold text-text sm:text-base">{card.name_vi}</span>
                  {card.name_en !== card.name_vi ? (
                    <span lang="en" className="text-xs text-text-muted">
                      {card.name_en}
                    </span>
                  ) : null}
                  <span className={`text-xs font-medium ${card.orientation === "reversed" ? "text-gold" : "text-crystal"}`}>
                    {orientationLabel(card.orientation)}
                  </span>
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>

      <p role="status" aria-live="polite" className="text-center text-sm text-text">
        {done ? t.reveal.done : t.reveal.flipping}
      </p>

      <div className="flex flex-wrap items-center justify-center gap-2">
        {done ? (
          <ButtonLink ref={ctaRef} href={resultPath(readingId)} size="lg">
            {t.reveal.cta}
          </ButtonLink>
        ) : (
          <Button variant="ghost" onClick={onSkip}>
            {t.skipAnimation}
          </Button>
        )}
      </div>

      <p className="text-center text-xs text-text-muted">{vi.disclaimer}</p>
    </StepSection>
  );
}
