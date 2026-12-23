// Implements: FR-UI-016 — cầu nối mỏng tới Web Speech API của trình duyệt: phát một đoạn bằng giọng vi-VN, huỷ đúng
// đoạn của mình, theo dõi danh sách giọng. Môi trường được truyền vào (window hoặc fake trong test). Văn bản chỉ đi
// vào `speechSynthesis` của máy — không có lời gọi mạng nào ở đây.
import { pickVietnameseVoice, type VoiceLike } from "@/components/reading/speech-queue";

/** Phần của `SpeechSynthesisUtterance` được dùng. */
export type UtteranceLike = {
  lang: string;
  rate: number;
  voice: VoiceLike | null;
  onend: ((event: SpeechSynthesisEvent) => unknown) | null;
  onerror: ((event: SpeechSynthesisErrorEvent) => unknown) | null;
};

/** Phần của `SpeechSynthesis` được dùng. */
export type SpeechSynthesisLike = {
  speak(utterance: UtteranceLike): void;
  cancel(): void;
  getVoices(): readonly VoiceLike[];
};

/** Phần của `window` được dùng — `window` thoả kiểu này khi `isSpeechSynthesisSupported(window)`. */
export type SpeechEnvironment = {
  speechSynthesis: SpeechSynthesisLike;
  SpeechSynthesisUtterance: new (text: string) => UtteranceLike;
};

export type ChunkHandlers = {
  /** Đoạn đọc xong. */
  onEnd(): void;
  /** Bị ngắt từ bên ngoài (trang khác gọi cancel, mất audio focus…) — coi như người dùng dừng. */
  onInterrupted(): void;
  /** Trình duyệt không phát được (synthesis-failed, voice-unavailable…). */
  onError(): void;
};

export const SPEECH_LANG = "vi-VN";
export const SPEECH_RATE = 1;

// Chrome có lỗi: utterance không còn tham chiếu JS bị thu gom rác và không bao giờ bắn `end`. Giữ tham chiếu tới
// khi đoạn kết thúc hoặc bị huỷ.
const inFlight = new Set<UtteranceLike>();

/**
 * Phát một đoạn. Trả hàm huỷ: huỷ khi đoạn chưa xong thì gọi `speechSynthesis.cancel()`, và mọi sự kiện đến sau khi
 * huỷ (kể cả `interrupted` do chính cancel gây ra) đều bị bỏ qua. Mỗi đoạn báo kết quả tối đa một lần.
 */
export function speakChunk(env: SpeechEnvironment, text: string, handlers: ChunkHandlers): () => void {
  const synth = env.speechSynthesis;
  const utterance = new env.SpeechSynthesisUtterance(text);
  utterance.lang = SPEECH_LANG;
  utterance.rate = SPEECH_RATE;
  const voice = pickVietnameseVoice(synth.getVoices());
  if (voice) utterance.voice = voice;

  let live = true;
  let settled = false;
  const settle = (): boolean => {
    if (settled) return false;
    settled = true;
    inFlight.delete(utterance);
    return live;
  };
  utterance.onend = () => {
    if (settle()) handlers.onEnd();
  };
  utterance.onerror = (event) => {
    if (!settle()) return;
    if (event.error === "interrupted" || event.error === "canceled") handlers.onInterrupted();
    else handlers.onError();
  };

  inFlight.add(utterance);
  synth.speak(utterance);

  return () => {
    if (!live) return;
    live = false;
    if (!settled) {
      inFlight.delete(utterance);
      synth.cancel();
    }
  };
}

/** "unknown" khi trình duyệt chưa nạp xong danh sách giọng (Chrome nạp bất đồng bộ, báo qua `voiceschanged`). */
export type VoiceAvailability = "unknown" | "vietnamese" | "missing";

export function voiceAvailability(voices: readonly VoiceLike[]): VoiceAvailability {
  if (voices.length === 0) return "unknown";
  return pickVietnameseVoice(voices) ? "vietnamese" : "missing";
}

type VoiceEventTarget = {
  addEventListener?: (type: "voiceschanged", listener: () => void) => void;
  removeEventListener?: (type: "voiceschanged", listener: () => void) => void;
};

/** Theo dõi `voiceschanged`; trình duyệt cũ không có EventTarget trên speechSynthesis thì không theo dõi. */
export function subscribeVoicesChanged(synth: object, onChange: () => void): () => void {
  const target = synth as VoiceEventTarget;
  if (typeof target.addEventListener !== "function" || typeof target.removeEventListener !== "function") {
    return () => {};
  }
  target.addEventListener("voiceschanged", onChange);
  return () => target.removeEventListener?.("voiceschanged", onChange);
}
