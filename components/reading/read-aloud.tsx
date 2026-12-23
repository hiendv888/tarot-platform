// Implements: FR-UI-016 — "Nghe luận giải": đọc to các phần được truyền vào bằng Web Speech API của trình duyệt, chỉ
// bằng giọng vi-VN cài sẵn trên máy (A17). Không render gì khi server render hoặc trình duyệt không có speechSynthesis.
// Máy chỉ có giọng online hoặc không có giọng vi: nút bị vô hiệu kèm lý do. Huỷ đọc khi unmount (rời trang), khi
// `pagehide` và khi nội dung đổi. Văn bản chỉ đi vào speechSynthesis của máy — không gửi đi đâu (R5).
"use client";

import { useEffect, useId, useMemo, useReducer, useRef, useSyncExternalStore, type Ref } from "react";
import {
  initialReadAloudState,
  readAloudReducer,
  readAloudStatusText,
  type ReadAloudState,
} from "@/components/reading/read-aloud-state";
import {
  speakChunk,
  subscribeVoicesChanged,
  voiceAvailability,
  type VoiceAvailability,
} from "@/components/reading/speech-player";
import { buildSpeechQueue, isSpeechSynthesisSupported, type SpeechSection } from "@/components/reading/speech-queue";
import { Button } from "@/components/ui/button";
import { readAloudText } from "@/lib/i18n/read-aloud";

const t = readAloudText;

// Hỗ trợ hay không không đổi trong vòng đời trang. Server snapshot = false: prerender và lần hydrate đầu không có nút,
// nút chỉ xuất hiện sau hydrate khi trình duyệt thật sự có speechSynthesis (không lệch markup).
const subscribeNothing = () => () => {};
const getSupported = () => isSpeechSynthesisSupported(window);
const getServerSupported = () => false;

const subscribeVoices = (onChange: () => void) =>
  isSpeechSynthesisSupported(window) ? subscribeVoicesChanged(window.speechSynthesis, onChange) : () => {};
const getVoiceAvailability = (): VoiceAvailability =>
  isSpeechSynthesisSupported(window) ? voiceAvailability(window.speechSynthesis.getVoices()) : "unknown";
const getServerVoiceAvailability = (): VoiceAvailability => "unknown";

export type ReadAloudProps = {
  /** Các phần luận giải theo thứ tự đọc; phần có `text` rỗng bị bỏ qua. */
  sections: readonly SpeechSection[];
  className?: string;
};

export function ReadAloud({ sections, className }: ReadAloudProps) {
  const supported = useSyncExternalStore(subscribeNothing, getSupported, getServerSupported);
  const queue = useMemo(() => buildSpeechQueue(sections), [sections]);
  if (!supported || queue.length === 0) return null;
  // Key là nội dung hàng đợi: nội dung đổi ⇒ player cũ unmount (huỷ giọng đang đọc) và player mới bắt đầu ở idle.
  // Mảng `sections` mới nhưng cùng nội dung (parent re-render) không làm gián đoạn việc đọc.
  return <ReadAloudPlayer key={queue.join("\n")} queue={queue} className={className} />;
}

function ReadAloudPlayer({ queue, className }: { queue: readonly string[]; className?: string }) {
  const [state, dispatch] = useReducer(readAloudReducer, initialReadAloudState);
  const voices = useSyncExternalStore(subscribeVoices, getVoiceAvailability, getServerVoiceAvailability);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const { status, index } = state;
  const chunk = status === "speaking" ? queue[index] : undefined;

  // Chỉ phát khi đang `speaking`; tạm dừng, dừng, unmount ⇒ cleanup huỷ đoạn đang đọc. Tiếp tục đọc lại đoạn dở từ
  // đầu (≤ 200 ký tự) — speechSynthesis.pause()/resume() không chạy ổn định trên Chrome Android.
  // Effect của cập nhật do click được React flush đồng bộ trong cùng sự kiện, nên speak() đầu tiên vẫn nằm trong user
  // gesture (iOS Safari đòi hỏi điều này).
  useEffect(() => {
    if (chunk === undefined) return;
    return speakChunk(window, chunk, {
      onEnd: () => dispatch({ type: "chunkEnd", index }),
      onInterrupted: () => dispatch({ type: "stop" }),
      onError: () => dispatch({ type: "fail" }),
      onNoVoice: () => dispatch({ type: "noVoice" }),
    });
  }, [chunk, index]);

  // Rời trang (đóng tab, điều hướng ngoài app, vào bfcache): dừng ngay, không chờ React dọn dẹp.
  useEffect(() => {
    const onPageHide = () => {
      window.speechSynthesis.cancel();
      dispatch({ type: "stop" });
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, []);

  return (
    <ReadAloudControls
      state={state}
      voiceMissing={voices === "missing"}
      className={className}
      primaryRef={primaryRef}
      onStart={() => dispatch({ type: "start", total: queue.length })}
      onPause={() => dispatch({ type: "pause" })}
      onResume={() => dispatch({ type: "resume" })}
      onStop={() => {
        dispatch({ type: "stop" });
        // Nút "Dừng" biến mất sau khi bấm: đưa focus về nút chính để người dùng bàn phím không mất vị trí.
        primaryRef.current?.focus();
      }}
    />
  );
}

export type ReadAloudControlsProps = {
  state: ReadAloudState;
  /** Máy không có giọng tiếng Việt cục bộ: nút "Nghe" bị vô hiệu, kèm lý do (không phát bằng giọng online — R5). */
  voiceMissing: boolean;
  className?: string;
  primaryRef?: Ref<HTMLButtonElement>;
  onStart(): void;
  onPause(): void;
  onResume(): void;
  onStop(): void;
};

/**
 * Phần trình bày (không đụng speechSynthesis). Nút chính là cùng một phần tử qua mọi trạng thái — nhãn đổi theo hành
 * động ("Nghe luận giải" → "Tạm dừng" ↔ "Tiếp tục") nên focus không mất; trạng thái báo qua vùng `aria-live`.
 */
export function ReadAloudControls({
  state,
  voiceMissing,
  className = "",
  primaryRef,
  onStart,
  onPause,
  onResume,
  onStop,
}: ReadAloudControlsProps) {
  const noteId = useId();
  const primary =
    state.status === "speaking"
      ? { label: t.pause, onClick: onPause }
      : state.status === "paused"
        ? { label: t.resume, onClick: onResume }
        : { label: t.start, onClick: onStart };

  return (
    <div role="group" aria-label={t.groupLabel} data-testid="read-aloud" className={`grid gap-2 ${className}`}>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          ref={primaryRef}
          variant="secondary"
          onClick={primary.onClick}
          disabled={voiceMissing && state.status === "idle"}
          aria-describedby={voiceMissing ? noteId : undefined}
          data-testid="read-aloud-primary"
        >
          {primary.label}
        </Button>
        {state.status !== "idle" ? (
          <Button variant="ghost" onClick={onStop} data-testid="read-aloud-stop">
            {t.stop}
          </Button>
        ) : null}
      </div>
      <p role="status" aria-live="polite" className="text-sm text-text-muted">
        {readAloudStatusText(state)}
      </p>
      {voiceMissing ? (
        <p id={noteId} className="text-sm text-text-muted">
          {t.noVietnameseVoice}
        </p>
      ) : null}
    </div>
  );
}
