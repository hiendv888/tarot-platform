// Implements: FR-UI-005, FR-UI-009 — lá tarot: mặt sau (úp) và mặt trước (lá server đã rút).
// Lá ngược: ảnh xoay 180° kèm nhãn "Ngược". Nhãn truy cập của lá đã lật gồm tên VI + EN, chiều và vị trí.
import Image from "next/image";
import { readingSpreadText as t } from "@/lib/i18n/reading";

export const CARD_BACK_IMAGE = "/tarot/card-back.webp";

/** Phần dữ liệu lá cần để hiển thị — trùng tên trường với `ReadingCard` của API. */
export type CardFaceData = {
  name_vi: string;
  name_en: string;
  orientation: "upright" | "reversed";
  image: string;
};

const FRAME =
  "relative block aspect-[7/12] w-full overflow-hidden rounded-lg border border-gold/40 bg-surface shadow-lg shadow-black/30";

export function orientationLabel(orientation: CardFaceData["orientation"]): string {
  return t.orientation[orientation];
}

/** Ví dụ: "Cái Chết (Death), Ngược, vị trí Tương lai". */
export function cardAccessibleLabel(card: CardFaceData, positionLabel?: string): string {
  const name = card.name_vi === card.name_en ? card.name_vi : `${card.name_vi} (${card.name_en})`;
  const base = `${name}, ${orientationLabel(card.orientation)}`;
  return positionLabel ? `${base}, ${t.reveal.position} ${positionLabel}` : base;
}

export type CardSideProps = {
  /** `sizes` cho ảnh tối ưu (mặt sau) — theo bề rộng thực tế của lá trong layout. */
  sizes?: string;
  className?: string;
};

/** Mặt sau của lá. Trang trí: phần tử bao ngoài chịu trách nhiệm nhãn truy cập. */
export function CardBack({ sizes = "120px", className }: CardSideProps) {
  return (
    <span className={[FRAME, className ?? ""].filter(Boolean).join(" ")}>
      <Image src={CARD_BACK_IMAGE} alt="" fill sizes={sizes} className="object-cover" draggable={false} />
    </span>
  );
}

/**
 * Mặt trước của lá đã rút. Ảnh dùng đúng URL gốc (`unoptimized`) để trùng với URL đã preload khi
 * response về, và tải ngay (`eager`) vì lá sắp được lật.
 */
export function CardFace({ card, className }: { card: CardFaceData; className?: string }) {
  const reversed = card.orientation === "reversed";
  return (
    <span className={[FRAME, className ?? ""].filter(Boolean).join(" ")}>
      <Image
        src={card.image}
        alt=""
        fill
        unoptimized
        loading="eager"
        draggable={false}
        className={reversed ? "rotate-180 object-cover" : "object-cover"}
      />
      {reversed ? (
        <span className="absolute inset-x-0 bottom-1.5 flex justify-center">
          <span className="rounded-full bg-bg/85 px-2 py-0.5 text-xs font-semibold text-gold">
            {t.orientation.reversed}
          </span>
        </span>
      ) : null}
    </span>
  );
}

export type TarotCardProps = CardSideProps & {
  card: CardFaceData;
  /** `false`: hiển thị mặt sau, nhãn không lộ tên lá. */
  revealed: boolean;
  positionLabel: string;
};

/** Lá tĩnh (không animation) với nhãn truy cập theo trạng thái úp/lật. */
export function TarotCard({ card, revealed, positionLabel, sizes, className }: TarotCardProps) {
  const label = revealed ? cardAccessibleLabel(card, positionLabel) : t.reveal.faceDown(positionLabel);
  return (
    <span role="img" aria-label={label} className={["block", className ?? ""].filter(Boolean).join(" ")}>
      {revealed ? <CardFace card={card} /> : <CardBack sizes={sizes} />}
    </span>
  );
}
