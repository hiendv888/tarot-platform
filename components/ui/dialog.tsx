// Implements: FR-UI-001, FR-UI-009 — hộp thoại modal truy cập được: role=dialog, aria-modal, focus trap,
// Esc đóng, trả focus về phần tử đã mở hộp thoại.
"use client";

import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { vi as t } from "@/lib/i18n/vi";

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), ' +
  'select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Vị trí phải chuyển focus tới khi nhấn Tab trong hộp thoại.
 * `null` = để trình duyệt tự chuyển (focus vẫn ở trong hộp thoại); `-1` = không có gì focus được,
 * giữ focus ở chính hộp thoại.
 */
export function nextFocusIndex({ count, current, shift }: { count: number; current: number; shift: boolean }): number | null {
  if (count === 0) return -1;
  if (current === -1) return shift ? count - 1 : 0;
  if (!shift && current === count - 1) return 0;
  if (shift && current === 0) return count - 1;
  return null;
}

export type DialogProps = {
  open: boolean;
  /** Gọi khi người dùng nhấn Esc, bấm nút Đóng hoặc bấm ra ngoài. Caller đặt `open=false`. */
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** Phần tử nhận focus khi mở; mặc định là phần tử focus được đầu tiên trong nội dung. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Bấm ra ngoài (backdrop) có đóng không. Mặc định `true`. */
  closeOnBackdrop?: boolean;
  className?: string;
};

/**
 * Dựa trên `<dialog>` + `showModal()`: phần còn lại của trang bị inert, hộp thoại nằm ở top layer.
 * Trạng thái mở/đóng do caller giữ (`open` + `onClose`).
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  initialFocusRef,
  closeOnBackdrop = true,
  className,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const openRef = useRef(open);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    openRef.current = open;
    const dialog = ref.current;
    if (!dialog || !open) return;

    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();
    const first =
      initialFocusRef?.current ??
      bodyRef.current?.querySelector<HTMLElement>(FOCUSABLE) ??
      dialog.querySelector<HTMLElement>(FOCUSABLE) ??
      dialog;
    first.focus();

    return () => {
      if (dialog.open) dialog.close();
      if (returnFocus?.isConnected) returnFocus.focus();
    };
  }, [open, initialFocusRef]);

  function handleKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "Tab" || !ref.current) return;
    const items = Array.from(ref.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = nextFocusIndex({ count: items.length, current, shift: event.shiftKey });
    if (next === null) return;
    event.preventDefault();
    (next === -1 ? ref.current : items[next]).focus();
  }

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        // Esc: không để trình duyệt tự đóng — trạng thái `open` thuộc về caller.
        event.preventDefault();
        onClose();
      }}
      onClose={() => {
        // Trình duyệt vẫn có thể tự đóng (vd. Esc lần hai không huỷ được): đồng bộ lại cho caller.
        if (openRef.current) onClose();
      }}
      onKeyDown={handleKeyDown}
      onClick={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) onClose();
      }}
      className={[
        "m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl border border-line bg-surface p-0 text-text",
        "backdrop:bg-bg/80 backdrop:backdrop-blur-sm",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="p-5 sm:p-6">
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 id={titleId} className="text-2xl text-text">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="-mr-2 -mt-1 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-text-muted hover:text-text"
          >
            <span aria-hidden="true" className="text-2xl leading-none">
              ×
            </span>
            <span className="sr-only">{t.common.close}</span>
          </button>
        </div>
        {description ? (
          <p id={descriptionId} className="mb-4 text-sm text-text-muted">
            {description}
          </p>
        ) : null}
        <div ref={bodyRef}>{children}</div>
      </div>
    </dialog>
  );
}
