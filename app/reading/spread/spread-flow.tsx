// Implements: FR-UI-005, FR-UI-006, FR-UI-009, FR-UI-011, FR-UI-014, FR-UI-015, FR-DRAW-011 — luồng /reading/spread:
// chọn spread (hai nhóm "Nhanh"/"Chuyên sâu") → bộ lá úp → chọn đủ N lá (bấm từng lá hoặc "Rút ngẫu nhiên tất cả") → MỘT
// request POST /api/v1/readings → lật lần lượt các lá server trả (spread từ 4 lá bày theo hình của spread) → tự chuyển
// tới /reading/result/{id} sau một nhịp dừng ngắn ("Xem luận giải" vẫn là link dự phòng).
// R1: UI chỉ gửi {question, topic, spread_type, context?}; lá thứ k người dùng bấm hiển thị lá display_order k của server.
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
import { DrawAllButton } from "@/components/reading/draw-all-button";
import { describeFailure } from "@/components/reading/failure-copy";
import { scheduleResultRedirect } from "@/components/reading/reveal-redirect";
import {
  createRequestGate,
  initSelection,
  mapPicksToCards,
  type DrawnSlot,
  type RequestGate,
  type SelectionState,
} from "@/components/reading/selection";
import { cardsByPosition, isDeepSpread, usesSpreadLayout } from "@/components/reading/spread-display";
import { applyDeckEvent, readingRequestBody, type DeckEvent } from "@/components/reading/spread-flow-state";
import { SpreadPicker } from "@/components/reading/spread-picker";
import { SupportScreen } from "@/components/reading/support-screen";
import { useStoredDraft } from "@/components/reading/use-stored-draft";
import { CardFlip } from "@/components/tarot/card-flip";
import { FACE_DOWN_DECK_SIZE, revealSchedule } from "@/components/tarot/deck-layout";
import { SpreadLayout } from "@/components/tarot/spread-layout";
import { CardBack, orientationLabel } from "@/components/tarot/tarot-card";
import { TarotDeck } from "@/components/tarot/tarot-deck";
import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { readingSpreadText as t } from "@/lib/i18n/reading";
import { spreadPickerText } from "@/lib/i18n/spreads";
import { vi } from "@/lib/i18n/vi";
import { SPREAD_CONFIG, type SpreadType } from "@/modules/reading/spread-config";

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
  // Spread đang chọn ở bước chọn (radio); giữ lại khi người dùng quay về từ bước chọn lá.
  const [chosen, setChosen] = useState<SpreadType | null>(null);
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

  // Bấm một lá úp hoặc "Rút ngẫu nhiên tất cả": cùng một đường, nên chỉ lần làm bộ chọn khoá mới gửi (và request gate
  // trong `send` chặn thêm lần thứ hai) — đúng MỘT request tạo reading (FR-UI-015).
  function handleDeck(event: DeckEvent) {
    const current = selectionRef.current;
    if (!current || phase.kind !== "pick" || !draft) return;
    const step = applyDeckEvent(current, event);
    if (step.state === current) return;
    selectionRef.current = step.state;
    setSelection(step.state);
    if (step.shouldSend) send(readingRequestBody(draft, phase.spread));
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
        spread={phase.spread}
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
        onPick={(index) => handleDeck({ type: "pick", index })}
        onDrawAll={() => handleDeck({ type: "drawAll" })}
        onRetry={retry}
        onBack={backToChoose}
        onSkip={() => setSkipped(true)}
      />
    );
  }

  return (
    <ChooseStep draft={draft} chosen={chosen} focusOnMount={focusSteps} onSelect={setChosen} onChoose={chooseSpread} />
  );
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
  chosen,
  focusOnMount,
  onSelect,
  onChoose,
}: {
  draft: ReadingDraft;
  chosen: SpreadType | null;
  focusOnMount: boolean;
  onSelect: (spread: SpreadType) => void;
  onChoose: (spread: SpreadType) => void;
}) {
  const titleId = useId();
  const chosenConfig = chosen ? SPREAD_CONFIG[chosen] : null;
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
      {/* Radio: phím mũi tên chỉ đổi lựa chọn; sang bước chọn lá bằng nút "Tiếp tục chọn lá" (FR-UI-009, FR-UI-014). */}
      <SpreadPicker value={chosen} onChange={onSelect} name="spread_type" />
      <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-bg/95 px-4 py-3 backdrop-blur-sm">
        <p className="text-sm text-text-muted">
          {chosenConfig ? t.choose.selected(chosenConfig.label, chosenConfig.cardCount) : t.choose.none}
        </p>
        <Button size="lg" disabled={chosen === null} onClick={() => chosen && onChoose(chosen)}>
          {t.choose.continue}
        </Button>
      </div>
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
  onDrawAll: () => void;
  onRetry: () => void;
  onBack: () => void;
  onSkip: () => void;
};

/** Ô vị trí trên bước chọn lá: 1–3 lá giữ cỡ cũ; spread nhiều lá dùng ô nhỏ để không đẩy bộ bài xuống quá xa. */
function pickSlotsClass(count: number): string {
  if (count === 1) return "max-w-28 grid-cols-1";
  if (count <= 3) return "max-w-72 grid-cols-3";
  if (count === 4) return "max-w-sm grid-cols-4";
  if (count === 6) return "max-w-md grid-cols-3 sm:max-w-xl sm:grid-cols-6";
  return "max-w-xl grid-cols-5";
}

function PickStep({
  spread,
  draft,
  selection,
  requesting,
  failure,
  instant,
  focusOnMount,
  onPick,
  onDrawAll,
  onRetry,
  onBack,
  onSkip,
}: PickStepProps) {
  const titleId = useId();
  const positions = SPREAD_CONFIG[spread].positions;
  const compactSlots = positions.length > 3;
  const status = requesting ? t.pick.drawing : t.pick.progress(selection.picks.length, selection.required);
  return (
    <StepSection titleId={titleId} wide>
      <div className="grid gap-2">
        <StepHeading id={titleId} focusOnMount={focusOnMount}>
          {t.pick.title}
        </StepHeading>
        <p className="text-text-muted">{t.pick.lead(selection.required)}</p>
        {isDeepSpread(spread) ? <p className="text-sm text-crystal">{spreadPickerText.deepNote}</p> : null}
      </div>
      <QuestionSummary draft={draft} />

      <ol
        aria-label={t.pick.slotsLabel}
        className={`mx-auto grid w-full ${compactSlots ? "gap-2" : "gap-3"} ${pickSlotsClass(positions.length)}`}
      >
        {positions.map((position, k) => {
          const deckIndex = selection.picks[k];
          return (
            <li key={position.key} className="grid min-w-0 content-start justify-items-center gap-1 text-center">
              <span
                className={
                  compactSlots
                    ? "flex min-h-[2lh] items-end justify-center text-[10px] leading-tight text-text-muted [overflow-wrap:anywhere] sm:text-xs"
                    : "text-xs text-text-muted sm:text-sm"
                }
              >
                {position.label}
              </span>
              {deckIndex === undefined ? (
                <span aria-hidden="true" className="block aspect-[7/12] w-full rounded-lg border border-dashed border-line-strong" />
              ) : (
                <CardBack sizes={compactSlots ? "64px" : "96px"} />
              )}
              <span className={compactSlots ? "sr-only" : "text-xs text-text"}>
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
        {/* Chọn hộ các lá úp còn thiếu (trình diễn) — vẫn chỉ một request, lá do server rút (R1, FR-UI-015). */}
        <DrawAllButton selection={selection} onDrawAll={onDrawAll} />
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
  spread: SpreadType;
  draft: ReadingDraft;
  readingId: string;
  slots: DrawnSlot[];
  instant: boolean;
  focusOnMount: boolean;
  onSkip: () => void;
};

function RevealStep({ spread, draft, readingId, slots, instant, focusOnMount, onSkip }: RevealStepProps) {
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

      {usesSpreadLayout(spread, slots.length) ? (
        <RevealSpreadLayout spread={spread} slots={slots} shown={shown} instant={instant} />
      ) : (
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
                {revealed ? <RevealedNames card={card} /> : null}
              </li>
            );
          })}
        </ol>
      )}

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

function RevealedNames({ card }: { card: ReadingCard }) {
  return (
    <span className="grid gap-0.5 text-center">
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
  );
}

/**
 * Lật bài cho spread từ 4 lá: mỗi lá vào ô vị trí của SpreadLayout (ghép theo position key), lật theo `display_order`
 * như hàng lá cũ. Thập tự Celtic chỉ hiện lá (tên nằm trong nhãn truy cập) để chữ thập giữ được hình.
 */
function RevealSpreadLayout({
  spread,
  slots,
  shown,
  instant,
}: {
  spread: SpreadType;
  slots: readonly DrawnSlot[];
  shown: number;
  instant: boolean;
}) {
  const placed = cardsByPosition(
    spread,
    slots.map((slot) => slot.card),
  );
  const showNames = SPREAD_CONFIG[spread].layout !== "celtic_cross";
  return (
    <SpreadLayout
      spread={spread}
      renderCard={(position, index) => {
        const card = placed[index];
        if (!card) {
          return <span aria-hidden="true" className="block aspect-[7/12] w-full rounded-lg border border-dashed border-line-strong" />;
        }
        const revealed = card.display_order < shown;
        return (
          <span className="grid justify-items-center gap-2">
            <CardFlip
              card={card}
              flipped={revealed}
              instant={instant}
              positionLabel={position.label}
              className="w-full"
              sizes="(min-width: 640px) 160px, 40vw"
            />
            {showNames && revealed ? <RevealedNames card={card} /> : null}
          </span>
        );
      }}
    />
  );
}
