// Implements: FR-UI-006, FR-USER-007 — công tắc "Giảm chuyển động" (role="switch", có nhãn, dùng được bằng bàn phím).
// Bấm ⇒ ghi `tarot.reduceMotion` (mọi `useReducedMotion` trong tab đổi ngay) rồi best-effort PATCH preferences;
// 401 khi chưa có session bị bỏ qua. Hai kiểu: `switch` (trang Lịch sử) và `link` nhỏ (đầu bước chuẩn bị /reading/new).
"use client";

import { useId, useState } from "react";
import { toggleReduceMotion } from "@/components/motion/reduce-motion-setting";
import { useReduceMotionSetting } from "@/components/motion/use-reduced-motion";
import { updatePreferences } from "@/components/reading/api-client";
import { vi } from "@/lib/i18n/vi";

const t = vi.motion;

export type ReduceMotionToggleProps = {
  appearance?: "switch" | "link";
  className?: string;
};

export function ReduceMotionToggle({ appearance = "switch", className = "" }: ReduceMotionToggleProps) {
  const { stored, system } = useReduceMotionSetting();
  const [blocked, setBlocked] = useState(false);
  const id = useId();
  const descriptionId = useId();
  const noticeId = useId();

  function toggle() {
    const step = toggleReduceMotion(stored, {
      env: window,
      save: (value) => updatePreferences({ reduceMotion: value }),
    });
    // Đồng bộ server là best-effort (`step.synced` không bao giờ reject): hiệu ứng do preference ở trình duyệt quyết.
    setBlocked(!step.savedLocally);
  }

  const notice = blocked ? (
    <p id={noticeId} role="status" className="text-sm text-danger">
      {t.storageBlocked}
    </p>
  ) : null;

  if (appearance === "link") {
    return (
      <div className={`grid justify-items-center gap-1 ${className}`}>
        <button
          id={id}
          type="button"
          role="switch"
          aria-checked={stored}
          aria-describedby={blocked ? noticeId : undefined}
          onClick={toggle}
          data-testid="reduce-motion-toggle"
          className="inline-flex min-h-11 items-center gap-1 text-sm text-crystal underline underline-offset-4 hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
        >
          <span>{t.label}</span>
          <span aria-hidden="true">: {stored ? t.on : t.off}</span>
        </button>
        {notice}
      </div>
    );
  }

  return (
    <div className={`grid gap-2 ${className}`}>
      <div className="flex items-start justify-between gap-4">
        <div className="grid gap-1">
          <label htmlFor={id} className="text-base text-text">
            {t.label}
          </label>
          <p id={descriptionId} className="text-sm text-text-muted">
            {t.description}
          </p>
          {system ? <p className="text-sm text-text-muted">{t.system}</p> : null}
        </div>
        <button
          id={id}
          type="button"
          role="switch"
          aria-checked={stored}
          aria-describedby={blocked ? `${descriptionId} ${noticeId}` : descriptionId}
          onClick={toggle}
          data-testid="reduce-motion-toggle"
          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-gold ${
            stored ? "border-gold bg-gold" : "border-line-strong bg-surface-raised"
          }`}
        >
          <span
            aria-hidden="true"
            className={`inline-block size-5 rounded-full ${stored ? "translate-x-6 bg-on-gold" : "translate-x-1 bg-text-muted"}`}
          />
        </button>
      </div>
      {notice}
    </div>
  );
}
