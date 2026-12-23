// Implements: FR-UI-005, FR-UI-006, FR-UI-009 — lật lá bằng rotateY (0.6 giây). Khi giảm chuyển động hoặc người
// dùng bỏ qua hiệu ứng (`instant`): hiện mặt trước ngay, không có animation 3D.
"use client";

import { motion } from "motion/react";
import { CARD_FLIP_DURATION_MS } from "@/components/tarot/deck-layout";
import {
  CardBack,
  CardFace,
  TarotCard,
  cardAccessibleLabel,
  type CardFaceData,
} from "@/components/tarot/tarot-card";
import { readingSpreadText as t } from "@/lib/i18n/reading";

export type CardFlipProps = {
  card: CardFaceData;
  /** `true` khi lá đã tới lượt lật. */
  flipped: boolean;
  /** Bỏ animation: đổi mặt tức thì. */
  instant: boolean;
  positionLabel: string;
  sizes?: string;
  className?: string;
};

export function CardFlip({ card, flipped, instant, positionLabel, sizes, className }: CardFlipProps) {
  if (instant) {
    return <TarotCard card={card} revealed={flipped} positionLabel={positionLabel} sizes={sizes} className={className} />;
  }

  const label = flipped ? cardAccessibleLabel(card, positionLabel) : t.reveal.faceDown(positionLabel);
  return (
    <span role="img" aria-label={label} className={["block perspective-[1200px]", className ?? ""].filter(Boolean).join(" ")}>
      <motion.span
        className="relative block transform-3d"
        initial={false}
        animate={{ rotateY: flipped ? 180 : 0 }}
        transition={{ duration: CARD_FLIP_DURATION_MS / 1000, ease: "easeInOut" }}
      >
        <span className="block backface-hidden">
          <CardBack sizes={sizes} />
        </span>
        {/* Mặt trước có sẵn trong DOM (ảnh tải trước khi lật), quay lưng lại cho tới khi lá được lật. */}
        <span className="absolute inset-0 block rotate-y-180 backface-hidden">
          <CardFace card={card} />
        </span>
      </motion.span>
    </span>
  );
}
