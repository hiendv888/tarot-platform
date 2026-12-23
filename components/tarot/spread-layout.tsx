// Implements: FR-UI-015, FR-DRAW-010, FR-UI-002 — bố trí các vị trí của một spread theo `layout` trong SPREAD_CONFIG:
// `row` (1–4 lá một hàng), `grid` (lưới 2–3 cột, mỗi ô có nhãn và mô tả vị trí), `celtic_cross` (chữ thập 6 lá bên trái
// — 1 tâm, 2 nằm ngang đè lên 1, 3 trên, 4 dưới, 5 trái, 6 phải — và cột 4 lá bên phải, 7 dưới cùng tới 10 trên cùng).
// Dưới 640 px Thập tự Celtic thành lưới 2 cột đánh số 1…10, không xoay lá, không bề rộng cố định ⇒ không cuộn ngang ở
// 320 px. Mọi ô có số thứ tự + nhãn vị trí. Component không có state/hook (dùng được ở server); lá bài (đã lật hay ô
// trống) do trang truyền vào qua `renderCard` — layout không biết và không quyết định lá nào ở đâu (R1).
import type { CSSProperties, ReactNode } from "react";
import { spreadLayoutText as t } from "@/lib/i18n/spreads";
import { SPREAD_CONFIG, type SpreadPosition, type SpreadType } from "@/modules/reading/spread-config";

export type SpreadLayoutProps = {
  spread: SpreadType;
  /** Nội dung lá ở vị trí `index` (0-based, theo thứ tự vị trí của spread). */
  renderCard: (position: SpreadPosition, index: number) => ReactNode;
  className?: string;
};

export type CelticCrossSlot = {
  /** Chỉ số vị trí: 0 là lá 1 … 9 là lá 10. */
  index: number;
  /** `cross`: chữ thập 6 lá; `staff`: cột 4 lá bên phải. */
  part: "cross" | "staff";
  /** Ô logic trong phần của nó, hàng 1 ở trên cùng: chữ thập 3×3, cột 4×1. */
  row: number;
  column: number;
  /** CSS `grid-area` (từ sm) trong lưới của phần đó. Mỗi hàng chữ thập gồm 3 track: nhãn trên · lá · nhãn dưới. */
  gridArea: string;
  rotateDeg: 0 | 90;
  /** Nhãn ở trên hay dưới lá (từ sm). Lá 1 và lá 2 chung một ô nên nhãn nằm ở hai phía. */
  caption: "top" | "bottom";
};

type CrossCell = Pick<CelticCrossSlot, "row" | "column" | "rotateDeg" | "caption">;

/** Theo thứ tự vị trí trong SPREAD_CONFIG.celtic_cross (Waite, "The Ancient Celtic Method of Divination"). */
const CROSS_CELLS: readonly CrossCell[] = [
  { row: 2, column: 2, rotateDeg: 0, caption: "bottom" }, // 1 hiện trạng — tâm
  { row: 2, column: 2, rotateDeg: 90, caption: "top" }, // 2 thách thức — nằm ngang, đè lên lá 1
  { row: 1, column: 2, rotateDeg: 0, caption: "top" }, // 3 điều hướng tới — trên
  { row: 3, column: 2, rotateDeg: 0, caption: "bottom" }, // 4 nền tảng — dưới
  { row: 2, column: 1, rotateDeg: 0, caption: "top" }, // 5 quá khứ gần — trái
  { row: 2, column: 3, rotateDeg: 0, caption: "top" }, // 6 tương lai gần — phải
];
const TRACKS_PER_CROSS_ROW = 3;
const STAFF_SIZE = 4;

export function celticCrossSlots(): CelticCrossSlot[] {
  const cross = CROSS_CELLS.map((cell, index): CelticCrossSlot => {
    const firstTrack = (cell.row - 1) * TRACKS_PER_CROSS_ROW + 1;
    return {
      index,
      part: "cross",
      ...cell,
      gridArea: `${firstTrack} / ${cell.column} / span ${TRACKS_PER_CROSS_ROW} / span 1`,
    };
  });
  const staff = Array.from({ length: STAFF_SIZE }, (_, k): CelticCrossSlot => {
    const row = STAFF_SIZE - k; // lá 7 ở dưới cùng, lá 10 trên cùng
    return {
      index: CROSS_CELLS.length + k,
      part: "staff",
      row,
      column: 1,
      gridArea: `${row} / 1 / span 1 / span 1`,
      rotateDeg: 0,
      caption: "top",
    };
  });
  return [...cross, ...staff];
}

export function SpreadLayout({ spread, renderCard, className }: SpreadLayoutProps) {
  const config = SPREAD_CONFIG[spread];
  const label = t.listLabel(config.label);
  const positions = config.positions as readonly SpreadPosition[];
  if (config.layout === "celtic_cross") {
    return <CelticCrossLayout label={label} positions={positions} renderCard={renderCard} className={className} />;
  }
  if (config.layout === "grid") {
    return <GridLayout label={label} positions={positions} renderCard={renderCard} className={className} />;
  }
  return <RowLayout label={label} positions={positions} renderCard={renderCard} className={className} />;
}

type LayoutProps = {
  label: string;
  positions: readonly SpreadPosition[];
  renderCard: SpreadLayoutProps["renderCard"];
  className?: string;
};

function classes(...parts: (string | false | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

function SlotCaption({ number, label, className }: { number: number; label: string; className?: string }) {
  return (
    <span className={classes("flex items-start justify-center gap-1.5 text-center text-xs font-medium text-text-muted", className)}>
      <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full border border-gold/60 text-[11px] leading-none text-gold">
        {number}
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
    </span>
  );
}

/** Hàng 1–4 lá (spread nhanh): giữ tỉ lệ của bước lật bài hiện có; 4 lá thành 2×2 trên di động. */
function rowColumns(count: number): string {
  if (count <= 1) return "max-w-52 grid-cols-1";
  if (count === 2) return "max-w-md grid-cols-2";
  if (count === 3) return "max-w-2xl grid-cols-3";
  return "max-w-3xl grid-cols-2 sm:grid-cols-4";
}

function RowLayout({ label, positions, renderCard, className }: LayoutProps) {
  return (
    <ol
      aria-label={label}
      data-layout="row"
      className={classes("mx-auto grid w-full gap-3 sm:gap-6", rowColumns(positions.length), className)}
    >
      {positions.map((position, index) => (
        <li key={position.key} data-position={position.key} className="grid content-start justify-items-center gap-2">
          <SlotCaption number={index + 1} label={position.label} className="sm:text-sm" />
          <div className="w-full">{renderCard(position, index)}</div>
        </li>
      ))}
    </ol>
  );
}

/**
 * Lưới có nhãn + mô tả vị trí (spread chuyên sâu 4–6 lá): 2 cột trên di động, 3 cột từ sm (4 lá giữ 2×2). Dùng flex-wrap
 * để hàng cuối thiếu ô vẫn căn giữa; basis chừa 0.25rem để tổng không vượt 100% vì làm tròn.
 */
function GridLayout({ label, positions, renderCard, className }: LayoutProps) {
  const threeColumns = positions.length !== 4;
  return (
    <ol
      aria-label={label}
      data-layout="grid"
      className={classes(
        "mx-auto flex w-full flex-wrap justify-center gap-x-3 gap-y-6 sm:gap-x-4",
        threeColumns ? "max-w-3xl" : "max-w-xl",
        className,
      )}
    >
      {positions.map((position, index) => (
        <li
          key={position.key}
          data-position={position.key}
          className={classes(
            "grid min-w-0 basis-[calc(50%-0.5rem)] content-start justify-items-center gap-2",
            threeColumns && "sm:basis-[calc(33.333%-0.75rem)]",
          )}
        >
          <SlotCaption number={index + 1} label={position.label} className="sm:text-sm" />
          <div className="w-full max-w-40">{renderCard(position, index)}</div>
          <p className="text-center text-xs text-text-muted">{position.hint}</p>
        </li>
      ))}
    </ol>
  );
}

/**
 * Thập tự Celtic. Bề rộng lá từ sm là `--cc-w`; khoảng cách cột chữ thập 0.5 × bề rộng lá đủ cho lá 2 nằm ngang (thò ra
 * ≈ 0.36 × bề rộng mỗi bên) không đè lá 5, 6. Mỗi ô chữ thập là subgrid 3 track (nhãn trên · lá · nhãn dưới) nên các lá
 * cùng hàng thẳng nhau và nhãn của lá 1, lá 2 không chồng lên nhau.
 */
function CelticCrossLayout({ label, positions, renderCard, className }: LayoutProps) {
  const map = celticCrossSlots();
  const slot = (index: number) => {
    const position = positions[index];
    const place = map[index];
    const style = { "--cc-area": place.gridArea } as CSSProperties;
    const inCross = place.part === "cross";
    return (
      <li
        key={position.key}
        data-position={position.key}
        style={style}
        className={classes(
          "grid min-w-0 content-start justify-items-center gap-1 sm:[grid-area:var(--cc-area)]",
          inCross && "sm:grid-rows-subgrid",
        )}
      >
        <SlotCaption
          number={index + 1}
          label={position.label}
          className={inCross ? (place.caption === "top" ? "sm:row-start-1" : "sm:row-start-3") : undefined}
        />
        <div
          className={classes(
            "w-full max-w-32 sm:max-w-none",
            inCross && "sm:row-start-2 sm:self-center",
            place.rotateDeg === 90 && "sm:z-10 sm:rotate-90",
          )}
        >
          {renderCard(position, index)}
        </div>
      </li>
    );
  };
  return (
    <div
      role="group"
      aria-label={label}
      data-layout="celtic_cross"
      className={classes(
        "mx-auto grid w-full max-w-md gap-5 [--cc-w:clamp(5rem,11vw,6.5rem)]",
        "sm:flex sm:max-w-none sm:items-center sm:justify-center sm:gap-[calc(var(--cc-w)*0.75)]",
        className,
      )}
    >
      <ol
        aria-label={t.crossLabel}
        className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-[repeat(3,var(--cc-w))] sm:grid-rows-[repeat(9,auto)] sm:gap-x-[calc(var(--cc-w)*0.5)] sm:gap-y-1"
      >
        {positions.slice(0, CROSS_CELLS.length).map((_, index) => slot(index))}
      </ol>
      <ol
        start={CROSS_CELLS.length + 1}
        aria-label={t.staffLabel}
        className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-[var(--cc-w)] sm:grid-rows-[repeat(4,auto)] sm:gap-y-3"
      >
        {positions.slice(CROSS_CELLS.length).map((_, k) => slot(CROSS_CELLS.length + k))}
      </ol>
    </div>
  );
}
