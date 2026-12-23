// Implements: FR-UI-005, FR-UI-006, FR-UI-009 — bộ lá úp để người dùng chọn: lưới trên di động (≥320 px, không
// cuộn ngang), xếp quạt từ md trở lên. Mỗi lá là <button aria-label="Lá bài số N">; lá đã chọn được đánh dấu và
// không chọn lại được. Chỉ là trình diễn: chỉ số lá úp không bao giờ được gửi lên server (R1).
"use client";

import { motion } from "motion/react";
import type { CSSProperties } from "react";
import { deckIntroTiming, fanLayout } from "@/components/tarot/deck-layout";
import { CardBack } from "@/components/tarot/tarot-card";
import { readingSpreadText as t } from "@/lib/i18n/reading";

export type TarotDeckProps = {
  /** Số lá úp. */
  size: number;
  /** Chỉ số lá đã chọn, theo thứ tự bấm. */
  picks: readonly number[];
  /** Đã chọn đủ: mọi lá báo không còn chọn được (vẫn focus được để không mất vị trí bàn phím). */
  locked: boolean;
  /** Đang chờ server rút bài. */
  busy: boolean;
  /** Hiệu ứng xuất hiện (tắt khi giảm chuyển động hoặc bỏ qua hiệu ứng). Chỉ đọc lúc mount. */
  animateIntro: boolean;
  onPick: (index: number) => void;
};

/** Thẻ di động: 5 cột (≥320 px), sm: 8 cột; md+: xếp quạt bằng biến CSS tất định. */
const LIST =
  "mx-auto grid w-full max-w-md grid-cols-5 gap-2 sm:max-w-2xl sm:grid-cols-8 md:relative md:block md:h-72 md:max-w-4xl";
// Quạt: lá sau đè lên lá trước, phần bấm được của mỗi lá là dải bên trái. Không nâng z-index cho lá đã chọn hay
// lá vừa được bấm (focus chuột) — làm vậy sẽ che dải bấm của lá bên phải. Chỉ nâng khi focus bằng bàn phím.
const ITEM =
  "relative md:absolute md:left-(--fan-left) md:top-(--fan-top) md:w-[88px] md:origin-bottom md:-translate-x-1/2 md:rotate-(--fan-rot) md:has-focus-visible:z-30";

export function TarotDeck({ size, picks, locked, busy, animateIntro, onPick }: TarotDeckProps) {
  const fan = fanLayout(size);
  return (
    <ul aria-label={t.pick.deckLabel} aria-busy={busy || undefined} className={LIST}>
      {fan.map((slot, index) => {
        const picked = picks.includes(index);
        const unavailable = picked || locked;
        const intro = deckIntroTiming(index, size);
        const style = {
          "--fan-left": `${slot.leftPct}%`,
          "--fan-top": `${slot.dropPx + 40}px`,
          "--fan-rot": `${slot.rotateDeg}deg`,
        } as CSSProperties;
        return (
          <motion.li
            key={index}
            style={style}
            className={ITEM}
            initial={animateIntro ? { opacity: 0, y: 24 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: intro.delay, duration: intro.duration, ease: "easeOut" }}
          >
            <button
              type="button"
              aria-label={t.pick.cardLabel(index + 1)}
              aria-pressed={picked}
              aria-disabled={unavailable || undefined}
              onClick={() => onPick(index)}
              className={[
                "relative block w-full rounded-lg transition-transform duration-200",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold",
                // Quạt: nhấc lá đã chọn lên cao để phần đầu lá (có nhãn "Đã chọn") nhô khỏi các lá bên cạnh.
                picked ? "-translate-y-3 ring-2 ring-gold md:-translate-y-8" : "",
                unavailable ? "cursor-default" : "cursor-pointer hover:-translate-y-1.5",
                locked && !picked ? "opacity-60" : "",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              <CardBack sizes="(min-width: 768px) 88px, (min-width: 640px) 10vw, 18vw" />
              {picked ? (
                <span className="absolute inset-x-1 bottom-1 rounded bg-bg/85 px-1 py-0.5 text-center text-[10px] leading-tight font-semibold text-gold sm:text-xs md:top-1 md:bottom-auto">
                  {t.pick.selected}
                </span>
              ) : null}
            </button>
          </motion.li>
        );
      })}
    </ul>
  );
}
