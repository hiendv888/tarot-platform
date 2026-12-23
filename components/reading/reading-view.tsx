// Implements: FR-UI-007, FR-UI-008, FR-READ-012, FR-READ-021, FR-UI-012, FR-SEC-007, FR-UI-015, FR-UI-016, FR-UI-017 — khung
// trang kết quả, render được ở server (không hook, không state). Bố cục thu gọn (FR-UI-017, DESIGN §11): câu hỏi (+ bối cảnh
// nếu có) → thông điệp chính (`summary`) → (nút "Nghe luận giải") → các lá → (trạng thái luận giải) → ý nghĩa từng lá (ý
// chính = câu đầu phân tích AI mở sẵn, phần còn lại sau "Đọc thêm") → lời khuyên → "Xem thêm" (câu chuyện của trải bài, cơ
// hội, thách thức, câu hỏi suy ngẫm) → đánh giá 👍/👎 (FR-UI-013) → disclaimer → (ô hỏi tiếp do caller truyền vào). Vùng thu
// gọn là <details>/<summary> gốc: đóng sẵn, mở/đóng bằng bàn phím không cần JS, trình đọc màn hình báo trạng thái; không có
// chuyển động (reduced motion). Áp cho mọi reading đã lưu — tách ý chính không phụ thuộc prompt version. Lá và ý nghĩa theo
// bộ bài (snapshot lúc rút) hiện ngay; phần AI mở sẵn hiện skeleton khi đang luận giải. Spread từ 4 lá bố trí theo hình của
// spread (SpreadLayout, FR-UI-015); spread 1–3 lá giữ hàng lá cũ. Disclaimer chỉ là câu tham khảo cố định — không hiển thị
// disclaimer do AI viết, kể cả reading v2 đã lưu. Mọi nội dung câu hỏi/bối cảnh/AI là React text node (R11).
import type { ReactNode } from "react";
import { formatReadingDateTime } from "@/components/history/history-format";
import type { CardAnalysis, Interpretation, ReadingCard, ReadingDetail } from "@/components/reading/api-client";
import { FeedbackPrompt } from "@/components/reading/feedback-prompt";
import { splitLeadSentence } from "@/components/reading/lead-sentence";
import { cardsByPosition, usesSpreadLayout } from "@/components/reading/spread-display";
import { SpreadLayout } from "@/components/tarot/spread-layout";
import { orientationLabel, TarotCard } from "@/components/tarot/tarot-card";
import { Skeleton } from "@/components/ui/skeleton";
import { resultText as t } from "@/lib/i18n/result";
import { vi } from "@/lib/i18n/vi";
import { SPREAD_CONFIG, type SpreadType } from "@/modules/reading/spread-config";

export type AnalysisDisplay =
  | { kind: "ready"; interpretation: Interpretation }
  /** Đang luận giải: skeleton cho các phần AI. */
  | { kind: "loading" }
  /** Không có luận giải để hiển thị (lỗi, chưa cấu hình AI): ẩn các phần AI, giữ lá + ý nghĩa bộ bài. */
  | { kind: "none" };

export type ReadingViewProps = {
  reading: ReadingDetail;
  analysis: AnalysisDisplay;
  /** Trạng thái luận giải (thông báo, lỗi + "Thử lại") — đặt ngay dưới các lá. */
  status?: ReactNode;
  /**
   * "Nghe luận giải" (FR-UI-016) — đặt ngay sau thông điệp chính, trước các lá và phân tích từng lá (màn hình đầu ở 360 px
   * dành cho thông điệp chính — FR-UI-017); caller chỉ truyền khi luận giải đã hoàn tất.
   */
  readAloud?: ReactNode;
  /** Ô hỏi tiếp — luôn nằm sau mọi phần luận giải và disclaimer. */
  followUp?: ReactNode;
};

export function positionText(card: Pick<ReadingCard, "position" | "position_label">): string {
  if (card.position_label) return card.position_label;
  return Object.hasOwn(vi.positions, card.position)
    ? vi.positions[card.position as keyof typeof vi.positions]
    : card.position;
}

const normalizeName = (name: string) => name.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Ghép `cards_analysis` với lá đã rút (cùng thứ tự `cards`). Server đã kiểm tập lá khớp (FR-READ-008), nhưng thứ
 * tự output tuỳ LLM: ghép theo vị trí trước, rồi theo tên (EN hoặc VI) cho phần còn lại. Không khớp ⇒ `null`.
 */
export function matchCardAnalyses(
  cards: readonly Pick<ReadingCard, "position" | "name_en" | "name_vi">[],
  analyses: readonly CardAnalysis[],
): (CardAnalysis | null)[] {
  const remaining = [...analyses];
  const take = (predicate: (a: CardAnalysis) => boolean): CardAnalysis | null => {
    const index = remaining.findIndex(predicate);
    return index === -1 ? null : remaining.splice(index, 1)[0];
  };
  const byPosition = cards.map((card) => take((a) => a.position.trim() === card.position));
  return byPosition.map((found, k) => {
    if (found) return found;
    const names = [normalizeName(cards[k].name_en), normalizeName(cards[k].name_vi)];
    return take((a) => names.includes(normalizeName(a.card_name)));
  });
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} data-testid={id} className="grid gap-3">
      <h2 id={id} className="text-2xl text-text sm:text-3xl">
        {title}
      </h2>
      {children}
    </section>
  );
}

function SkeletonLines({ lines = 3 }: { lines?: number }) {
  const widths = ["w-full", "w-11/12", "w-4/5", "w-2/3"];
  return (
    <div className="grid gap-2">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={`h-4 ${widths[i % widths.length]}`} />
      ))}
    </div>
  );
}

function Paragraph({ children }: { children: string }) {
  return <p className="whitespace-pre-line text-text [overflow-wrap:anywhere]">{children}</p>;
}

function TextList({ items }: { items: readonly string[] }) {
  if (items.length === 0) return <p className="text-sm text-text-muted">{t.emptyList}</p>;
  return (
    <ul className="grid list-disc gap-2 pl-5 text-text marker:text-gold">
      {items.map((item, i) => (
        <li key={i} className="whitespace-pre-line [overflow-wrap:anywhere]">
          {item}
        </li>
      ))}
    </ul>
  );
}

function AiSection({
  id,
  title,
  analysis,
  render,
}: {
  id: string;
  title: string;
  analysis: AnalysisDisplay;
  render: (interpretation: Interpretation) => ReactNode;
}) {
  if (analysis.kind === "none") return null;
  return (
    <Section id={id} title={title}>
      {analysis.kind === "ready" ? render(analysis.interpretation) : <SkeletonLines />}
    </Section>
  );
}

function QuestionSection({ reading }: { reading: ReadingDetail }) {
  const topic = reading.topic ? vi.topics[reading.topic] : null;
  const date = formatReadingDateTime(reading.created_at);
  return (
    <Section id="result-question" title={t.sections.question}>
      <p className="whitespace-pre-line text-lg text-text [overflow-wrap:anywhere]">{reading.question}</p>
      {reading.context ? (
        <div data-testid="reading-context" className="grid gap-1 rounded-xl border border-line/60 bg-surface/60 px-4 py-3">
          <p className="text-sm font-medium text-text-muted">{t.contextLabel}</p>
          <p className="whitespace-pre-line text-text [overflow-wrap:anywhere]">{reading.context}</p>
        </div>
      ) : null}
      <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {date ? (
          <div className="flex items-center gap-2">
            <dt className="text-text-muted">{t.meta.date}:</dt>
            <dd className="text-text tabular-nums">
              <time dateTime={reading.created_at}>{date}</time>
            </dd>
          </div>
        ) : null}
        {topic ? (
          <div className="flex items-center gap-2">
            <dt className="text-text-muted">{t.meta.topic}:</dt>
            <dd className="rounded-full border border-crystal/60 px-3 py-0.5 text-text">{topic}</dd>
          </div>
        ) : null}
        <div className="flex items-center gap-2">
          <dt className="text-text-muted">{t.meta.spread}:</dt>
          <dd className="text-text">{vi.spreads[reading.spread_type].name}</dd>
        </div>
        {reading.is_daily ? (
          <div className="flex items-center gap-2">
            <dt className="sr-only">{t.meta.daily}</dt>
            <dd className="rounded-full border border-gold/60 px-3 py-0.5 text-gold">{t.meta.daily}</dd>
          </div>
        ) : null}
      </dl>
    </Section>
  );
}

function CardNames({ card }: { card: ReadingCard }) {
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

/** Hàng lá của spread 1–3 lá — giữ nguyên bố cục trước khi có spread chuyên sâu (reading cũ trông như cũ). */
function CardRow({ cards }: { cards: readonly ReadingCard[] }) {
  return (
    <ol className={`mx-auto grid w-full gap-3 sm:gap-6 ${cards.length === 1 ? "max-w-52 grid-cols-1" : "max-w-2xl grid-cols-3"}`}>
      {cards.map((card) => {
        const position = positionText(card);
        return (
          <li key={card.display_order} className="grid content-start justify-items-center gap-2 text-center">
            <span className="text-xs font-medium text-text-muted sm:text-sm">{position}</span>
            <TarotCard card={card} revealed positionLabel={position} className="w-full" sizes="(min-width: 640px) 200px, 30vw" />
            <CardNames card={card} />
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Spread từ 4 lá: mỗi lá vào đúng ô vị trí của SpreadLayout (ghép theo position key). Thập tự Celtic chỉ hiện lá — tên
 * nằm trong nhãn truy cập và phần "Ý nghĩa từng lá" — để chữ thập giữ được hình (lá 2 nằm ngang).
 */
function SpreadCards({ spread, cards }: { spread: SpreadType; cards: readonly ReadingCard[] }) {
  const placed = cardsByPosition(spread, cards);
  const showNames = SPREAD_CONFIG[spread].layout !== "celtic_cross";
  return (
    <SpreadLayout
      spread={spread}
      renderCard={(position, index) => {
        const card = placed[index];
        if (!card) {
          return <span aria-hidden="true" className="block aspect-[7/12] w-full rounded-lg border border-dashed border-line-strong" />;
        }
        return (
          <span className="grid justify-items-center gap-2">
            <TarotCard card={card} revealed positionLabel={position.label} className="w-full" sizes="(min-width: 640px) 160px, 40vw" />
            {showNames ? <CardNames card={card} /> : null}
          </span>
        );
      }}
    />
  );
}

function CardsSection({ reading }: { reading: ReadingDetail }) {
  const { spread_type: spread, cards } = reading;
  return (
    <Section id="result-cards" title={t.sections.cards}>
      {usesSpreadLayout(spread, cards.length) ? <SpreadCards spread={spread} cards={cards} /> : <CardRow cards={cards} />}
    </Section>
  );
}

/** Mũi tên của vùng thu gọn — xoay khi mở, không có chuyển động (reduced motion). */
function DisclosureChevron() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 shrink-0 group-open:rotate-180" fill="none">
      <path d="M5 8l5 5 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// <summary> bỏ marker mặc định (Safari) — trạng thái mở/đóng nhìn bằng mũi tên, trình đọc màn hình đọc từ <details>.
const SUMMARY_CLASS =
  "flex min-h-11 cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold";

/**
 * Phân tích AI của một lá: câu đầu (ý chính, FR-READ-024) mở sẵn, phần còn lại sau "Đọc thêm" (FR-UI-017). Không tách
 * được ⇒ cả đoạn hiện sẵn, không có "Đọc thêm".
 */
function CardAnalysisText({ card, text }: { card: ReadingCard; text: string }) {
  const { lead, rest } = splitLeadSentence(text);
  return (
    <div className="grid gap-1">
      <p className="text-sm font-medium text-gold">{t.card.aiMeaning}</p>
      <Paragraph>{lead}</Paragraph>
      {rest ? (
        <details data-testid="card-analysis-more" className="group">
          <summary className={`${SUMMARY_CLASS} w-fit text-sm font-medium text-crystal`}>
            <span>
              {t.card.readMore}
              <span className="sr-only"> {t.card.readMoreLabel(card.name_vi, positionText(card))}</span>
            </span>
            <DisclosureChevron />
          </summary>
          <div className="pb-1">
            <Paragraph>{rest}</Paragraph>
          </div>
        </details>
      ) : null}
    </div>
  );
}

function CardMeaningsSection({ cards, analysis }: { cards: readonly ReadingCard[]; analysis: AnalysisDisplay }) {
  const matched = analysis.kind === "ready" ? matchCardAnalyses(cards, analysis.interpretation.cards_analysis) : [];
  return (
    <Section id="result-card-meanings" title={t.sections.cardMeanings}>
      <ol className="grid gap-4">
        {cards.map((card, k) => {
          const keywords = card.keywords_vi ?? card.keywords;
          const meaning = card.meaning_vi ?? card.meaning;
          const ai = matched[k];
          return (
            <li key={card.display_order} className="grid gap-3 rounded-2xl border border-line bg-surface p-5 sm:p-6">
              <h3 className="text-xl text-text">
                {positionText(card)}: {card.name_vi} · {orientationLabel(card.orientation)}
              </h3>
              {keywords.length > 0 ? (
                <p className="text-sm text-text-muted">
                  <span className="font-medium">{t.card.keywords}:</span> {keywords.join(", ")}
                </p>
              ) : null}
              {meaning ? (
                // Nghĩa theo bộ bài là grounding, thu gọn mặc định; luận giải AI bên dưới mới là phần nói với người
                // dùng (INPUT 2026-12-23). <details> gốc: dùng được bằng bàn phím, không cần JS.
                <details className="rounded-xl border border-line/60 px-4">
                  <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-crystal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold">
                    {t.card.deckMeaningToggle}
                  </summary>
                  <div className="pb-3">
                    <Paragraph>{meaning}</Paragraph>
                  </div>
                </details>
              ) : null}
              {analysis.kind === "loading" ? <SkeletonLines lines={2} /> : null}
              {ai ? <CardAnalysisText card={card} text={ai.interpretation} /> : null}
            </li>
          );
        })}
      </ol>
    </Section>
  );
}

/**
 * "Xem thêm" (FR-UI-017): câu chuyện của trải bài, cơ hội, thách thức, câu hỏi suy ngẫm — đóng sẵn. Chỉ có khi luận giải đã
 * sẵn sàng (lúc đang luận giải chỉ các phần mở sẵn có skeleton).
 */
function MoreSection({ analysis }: { analysis: AnalysisDisplay }) {
  if (analysis.kind !== "ready") return null;
  const { overall_interpretation, positive_aspects, challenges, reflection_questions } = analysis.interpretation;
  const s = t.sections;
  return (
    <details data-testid="result-more" className="group rounded-2xl border border-line bg-surface/60">
      <summary className={`${SUMMARY_CLASS} justify-between rounded-2xl px-5 py-4 text-crystal`}>
        <span className="grid gap-1">
          <span className="text-xl text-text">{t.more.toggle}</span>
          <span className="text-sm text-text-muted">{t.more.hint}</span>
        </span>
        <DisclosureChevron />
      </summary>
      <div className="grid gap-8 border-t border-line px-5 py-6">
        <Section id="result-story" title={t.story}>
          <Paragraph>{overall_interpretation}</Paragraph>
        </Section>
        <Section id="result-opportunities" title={s.opportunities}>
          <TextList items={positive_aspects} />
        </Section>
        <Section id="result-challenges" title={s.challenges}>
          <TextList items={challenges} />
        </Section>
        <Section id="result-reflection" title={s.reflection}>
          <TextList items={reflection_questions} />
        </Section>
      </div>
    </details>
  );
}

function Disclaimer() {
  return (
    <aside data-testid="result-disclaimer" className="rounded-xl border border-line bg-surface/60 p-4 text-sm text-text-muted">
      <p>{vi.disclaimer}</p>
    </aside>
  );
}

export function ReadingView({ reading, analysis, status, readAloud, followUp }: ReadingViewProps) {
  const s = t.sections;
  return (
    <article data-testid="reading-result" className="mx-auto grid w-full max-w-3xl gap-8 px-4 py-8 sm:py-12">
      <h1 className="text-3xl text-text sm:text-4xl">{t.title}</h1>
      <QuestionSection reading={reading} />
      <AiSection
        id="result-overview"
        title={s.mainMessage}
        analysis={analysis}
        render={(i) => <p className="whitespace-pre-line text-lg text-text [overflow-wrap:anywhere]">{i.summary}</p>}
      />
      {readAloud}
      <CardsSection reading={reading} />
      {status}
      <CardMeaningsSection cards={reading.cards} analysis={analysis} />
      <AiSection id="result-advice" title={s.advice} analysis={analysis} render={(i) => <Paragraph>{i.advice}</Paragraph>} />
      <MoreSection analysis={analysis} />
      {analysis.kind === "ready" ? <FeedbackPrompt readingId={reading.id} initial={reading.feedback} /> : null}
      <Disclaimer />
      {followUp}
    </article>
  );
}
