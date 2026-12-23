// Implements: FR-UI-016 — "Nghe luận giải": máy trạng thái phát/tạm dừng/dừng, phát từng đoạn bằng giọng vi-VN qua
// Web Speech API (fake speechSynthesis), không render gì khi server render hoặc trình duyệt không hỗ trợ, không gửi
// nội dung đi đâu.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReadAloud, ReadAloudControls, type ReadAloudControlsProps } from "@/components/reading/read-aloud";
import {
  initialReadAloudState,
  readAloudReducer,
  readAloudStatusText,
  type ReadAloudAction,
  type ReadAloudState,
} from "@/components/reading/read-aloud-state";
import {
  SPEECH_LANG,
  SPEECH_RATE,
  speakChunk,
  voiceAvailability,
  type SpeechEnvironment,
  type UtteranceLike,
} from "@/components/reading/speech-player";
import type { VoiceLike } from "@/components/reading/speech-queue";

const run = (actions: ReadAloudAction[], from: ReadAloudState = initialReadAloudState) =>
  actions.reduce(readAloudReducer, from);

describe("readAloudReducer", () => {
  it("goes idle → speaking → paused → speaking → idle (done) through every chunk in order", () => {
    let s = readAloudReducer(initialReadAloudState, { type: "start", total: 3 });
    expect(s).toEqual({ status: "speaking", index: 0, total: 3, outcome: null });
    s = readAloudReducer(s, { type: "chunkEnd", index: 0 });
    expect(s).toMatchObject({ status: "speaking", index: 1 });
    s = readAloudReducer(s, { type: "pause" });
    expect(s).toMatchObject({ status: "paused", index: 1, total: 3 });
    s = readAloudReducer(s, { type: "resume" });
    expect(s).toMatchObject({ status: "speaking", index: 1, total: 3 });
    s = readAloudReducer(s, { type: "chunkEnd", index: 1 });
    expect(s).toMatchObject({ status: "speaking", index: 2 });
    s = readAloudReducer(s, { type: "chunkEnd", index: 2 });
    expect(s).toEqual({ status: "idle", index: 0, total: 0, outcome: "done" });
  });

  it("stop clears the queue position from speaking or paused; the next start begins at the first chunk", () => {
    const speaking = run([{ type: "start", total: 5 }, { type: "chunkEnd", index: 0 }, { type: "chunkEnd", index: 1 }]);
    expect(readAloudReducer(speaking, { type: "stop" })).toEqual({ status: "idle", index: 0, total: 0, outcome: "stopped" });
    const paused = readAloudReducer(speaking, { type: "pause" });
    const stopped = readAloudReducer(paused, { type: "stop" });
    expect(stopped).toEqual({ status: "idle", index: 0, total: 0, outcome: "stopped" });
    expect(readAloudReducer(stopped, { type: "start", total: 5 })).toEqual({
      status: "speaking",
      index: 0,
      total: 5,
      outcome: null,
    });
  });

  it("no local Vietnamese voice at play time ends the session as noVoice (nothing was spoken)", () => {
    expect(run([{ type: "start", total: 2 }, { type: "noVoice" }])).toEqual({
      status: "idle",
      index: 0,
      total: 0,
      outcome: "noVoice",
    });
    expect(readAloudReducer(initialReadAloudState, { type: "noVoice" })).toBe(initialReadAloudState);
  });

  it("a playback error ends the session as failed; starting again clears it", () => {
    const failed = run([{ type: "start", total: 2 }, { type: "fail" }]);
    expect(failed).toEqual({ status: "idle", index: 0, total: 0, outcome: "failed" });
    expect(readAloudReducer(failed, { type: "start", total: 2 }).outcome).toBeNull();
  });

  it("ignores actions that do not apply to the current state (same object back, no re-render)", () => {
    const idle = initialReadAloudState;
    const speaking = readAloudReducer(idle, { type: "start", total: 3 });
    const paused = readAloudReducer(speaking, { type: "pause" });
    const cases: Array<[ReadAloudState, ReadAloudAction]> = [
      [idle, { type: "start", total: 0 }],
      [idle, { type: "pause" }],
      [idle, { type: "resume" }],
      [idle, { type: "chunkEnd", index: 0 }],
      [idle, { type: "stop" }],
      [idle, { type: "fail" }],
      [speaking, { type: "resume" }],
      [speaking, { type: "chunkEnd", index: 2 }], // sự kiện kết thúc của đoạn cũ
      [paused, { type: "pause" }],
      [paused, { type: "chunkEnd", index: 0 }], // đoạn bị huỷ khi tạm dừng vẫn có thể bắn onend
    ];
    for (const [state, action] of cases) {
      expect(readAloudReducer(state, action), `${state.status} + ${action.type}`).toBe(state);
    }
  });
});

describe("readAloudStatusText", () => {
  it("announces the part being read as n/N, counting from 1", () => {
    const speaking = run([{ type: "start", total: 4 }, { type: "chunkEnd", index: 0 }]);
    expect(readAloudStatusText(speaking)).toBe("Đang đọc phần 2/4…");
    expect(readAloudStatusText(readAloudReducer(speaking, { type: "pause" }))).toBe("Đã tạm dừng ở phần 2/4.");
  });

  it("says how the last session ended, and nothing before the first one", () => {
    expect(readAloudStatusText(initialReadAloudState)).toBe("");
    expect(readAloudStatusText(run([{ type: "start", total: 1 }, { type: "chunkEnd", index: 0 }]))).toBe(
      "Đã đọc xong phần luận giải.",
    );
    expect(readAloudStatusText(run([{ type: "start", total: 1 }, { type: "stop" }]))).toBe("Đã dừng đọc.");
    expect(readAloudStatusText(run([{ type: "start", total: 1 }, { type: "fail" }]))).toBe(
      "Trình duyệt chưa phát được giọng đọc. Bạn có thể thử lại.",
    );
  });
});

describe("ReadAloud: server render and unsupported browsers", () => {
  const sections = [{ title: "Tóm tắt", text: "Bạn đang đứng trước một ngã rẽ." }];

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders nothing on the server (no button before the client knows speechSynthesis exists)", () => {
    expect(renderToStaticMarkup(<ReadAloud sections={sections} />)).toBe("");
  });

  it("still renders nothing in the server snapshot even if a global speechSynthesis exists (no hydration mismatch)", () => {
    class Utterance {}
    vi.stubGlobal("window", { speechSynthesis: { getVoices: () => [] }, SpeechSynthesisUtterance: Utterance });
    expect(renderToStaticMarkup(<ReadAloud sections={sections} className="mt-4" />)).toBe("");
  });
});

describe("ReadAloudControls", () => {
  const noop = () => {};
  const render = (state: ReadAloudState, extra: Partial<ReadAloudControlsProps> = {}) =>
    renderToStaticMarkup(
      <ReadAloudControls
        state={state}
        voiceMissing={false}
        onStart={noop}
        onPause={noop}
        onResume={noop}
        onStop={noop}
        {...extra}
      />,
    );
  const buttons = (html: string) => [...html.matchAll(/<button\b[^>]*>(.*?)<\/button>/g)].map((m) => m[1]);
  const statusRegion = (html: string) => html.match(/<p\b[^>]*role="status"[^>]*>(.*?)<\/p>/);

  it("offers only 'Nghe luận giải' while idle, with an empty polite live region ready for announcements", () => {
    const html = render(initialReadAloudState);
    expect(buttons(html)).toEqual(["Nghe luận giải"]);
    const region = statusRegion(html);
    expect(region?.[0]).toContain('aria-live="polite"');
    expect(region?.[1]).toBe("");
    expect(html).toMatch(/role="group"[^>]*aria-label="[^"]+"/);
  });

  it("offers 'Tạm dừng' and 'Dừng' while speaking and announces the part", () => {
    const html = render(run([{ type: "start", total: 5 }, { type: "chunkEnd", index: 0 }]));
    expect(buttons(html)).toEqual(["Tạm dừng", "Dừng"]);
    expect(statusRegion(html)?.[1]).toBe("Đang đọc phần 2/5…");
  });

  it("offers 'Tiếp tục' and 'Dừng' while paused", () => {
    const html = render(run([{ type: "start", total: 5 }, { type: "pause" }]));
    expect(buttons(html)).toEqual(["Tiếp tục", "Dừng"]);
    expect(statusRegion(html)?.[1]).toBe("Đã tạm dừng ở phần 1/5.");
  });

  it("every control is a real, focusable button (type=button, not disabled)", () => {
    const html = render(run([{ type: "start", total: 2 }]));
    for (const tag of html.match(/<button\b[^>]*>/g) ?? []) {
      expect(tag).toContain('type="button"');
      // Thuộc tính `disabled=""` (không nhầm với tiền tố class Tailwind `disabled:`).
      expect(tag).not.toMatch(/\sdisabled(?:=|\s|>)/);
    }
  });

  it("without a local Vietnamese voice: 'Nghe luận giải' is disabled and the note says why (review fix R5)", () => {
    const note = "Máy bạn chưa có giọng đọc tiếng Việt cài sẵn nên chưa nghe được luận giải.";
    const html = render(initialReadAloudState, { voiceMissing: true });
    expect(html).toContain(note);
    const tag = html.match(/<button\b[^>]*data-testid="read-aloud-primary"[^>]*>/)?.[0] ?? "";
    expect(tag).toMatch(/\sdisabled(?:=|\s|>)/);
    const describedBy = tag.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(describedBy).toBeDefined();
    expect(html).toContain(`id="${describedBy}"`);

    const ok = render(initialReadAloudState);
    expect(ok).not.toContain(note);
    expect(ok.match(/<button\b[^>]*data-testid="read-aloud-primary"[^>]*>/)?.[0]).not.toMatch(/\sdisabled(?:=|\s|>)/);
  });

  it("announces that nothing was read when the voice disappeared at play time", () => {
    const html = render(run([{ type: "start", total: 3 }, { type: "noVoice" }]));
    expect(buttons(html)).toEqual(["Nghe luận giải"]);
    expect(statusRegion(html)?.[1]).toBe("Máy bạn chưa có giọng đọc tiếng Việt cài sẵn nên chưa nghe được luận giải.");
  });
});

class FakeUtterance implements UtteranceLike {
  lang = "";
  rate = 0;
  voice: VoiceLike | null = null;
  onend: ((event: SpeechSynthesisEvent) => unknown) | null = null;
  onerror: ((event: SpeechSynthesisErrorEvent) => unknown) | null = null;
  constructor(readonly text: string) {}
  end() {
    this.onend?.({} as SpeechSynthesisEvent);
  }
  fail(error: string) {
    this.onerror?.({ error } as SpeechSynthesisErrorEvent);
  }
}

const viLocal: VoiceLike = { lang: "vi-VN", name: "Linh", localService: true };

function fakeSpeech(voices: VoiceLike[] = [viLocal]) {
  const spoken: FakeUtterance[] = [];
  const calls = { cancel: 0 };
  const env: SpeechEnvironment = {
    speechSynthesis: {
      speak: (u) => {
        spoken.push(u as FakeUtterance);
      },
      cancel: () => {
        calls.cancel += 1;
      },
      getVoices: () => voices,
    },
    SpeechSynthesisUtterance: FakeUtterance,
  };
  const handlers = { onEnd: vi.fn(), onInterrupted: vi.fn(), onError: vi.fn(), onNoVoice: vi.fn() };
  return { env, spoken, calls, handlers };
}

describe("speakChunk", () => {
  it("speaks exactly the given chunk in vi-VN at normal rate with the device's Vietnamese voice", () => {
    const viVoice: VoiceLike = { lang: "vi-VN", name: "Linh", localService: true };
    const { env, spoken, handlers } = fakeSpeech([{ lang: "en-US" }, viVoice]);
    speakChunk(env, "Bạn đang đứng trước một ngã rẽ.", handlers);
    expect(spoken).toHaveLength(1);
    expect(spoken[0]).toMatchObject({ text: "Bạn đang đứng trước một ngã rẽ.", lang: "vi-VN", rate: 1 });
    expect(spoken[0].voice).toBe(viVoice);
    expect(SPEECH_LANG).toBe("vi-VN");
    expect(SPEECH_RATE).toBe(1);
  });

  // Review fix (R5): không có giọng vi cục bộ thì trình duyệt sẽ tự chọn giọng mặc định cho vi-VN — có thể là giọng
  // online gửi văn bản lên máy chủ của hãng. Không phát gì, báo onNoVoice.
  it.each([
    ["no Vietnamese voice at all", [{ lang: "en-US", localService: true }]],
    ["only an online Vietnamese voice", [{ lang: "vi-VN", name: "HoaiMy Online", localService: false }]],
    ["the voice list is not loaded yet", []],
  ] as [string, VoiceLike[]][])("does not speak when there is %s", (_label, voices) => {
    const { env, spoken, calls, handlers } = fakeSpeech(voices);
    const dispose = speakChunk(env, "Một.", handlers);
    expect(spoken).toHaveLength(0);
    expect(handlers.onNoVoice).toHaveBeenCalledTimes(1);
    expect(handlers.onEnd).not.toHaveBeenCalled();
    expect(handlers.onError).not.toHaveBeenCalled();
    dispose();
    expect(calls.cancel).toBe(0);
  });

  it("reports the end of the chunk once, and does not cancel speech that already finished", () => {
    const { env, spoken, calls, handlers } = fakeSpeech();
    const dispose = speakChunk(env, "Một.", handlers);
    spoken[0].end();
    spoken[0].end();
    expect(handlers.onEnd).toHaveBeenCalledTimes(1);
    dispose();
    expect(calls.cancel).toBe(0);
  });

  it("disposing mid-chunk cancels speech and swallows the events the cancel causes", () => {
    const { env, spoken, calls, handlers } = fakeSpeech();
    const dispose = speakChunk(env, "Một.", handlers);
    dispose();
    dispose();
    expect(calls.cancel).toBe(1);
    spoken[0].fail("interrupted");
    spoken[0].end();
    expect(handlers.onEnd).not.toHaveBeenCalled();
    expect(handlers.onInterrupted).not.toHaveBeenCalled();
    expect(handlers.onError).not.toHaveBeenCalled();
  });

  it("an interruption from outside (another cancel, audio focus lost) is a stop, any other error is a failure", () => {
    const a = fakeSpeech();
    speakChunk(a.env, "Một.", a.handlers);
    a.spoken[0].fail("interrupted");
    expect(a.handlers.onInterrupted).toHaveBeenCalledTimes(1);
    expect(a.handlers.onError).not.toHaveBeenCalled();

    const b = fakeSpeech();
    speakChunk(b.env, "Một.", b.handlers);
    b.spoken[0].fail("canceled");
    expect(b.handlers.onInterrupted).toHaveBeenCalledTimes(1);

    const c = fakeSpeech();
    speakChunk(c.env, "Một.", c.handlers);
    c.spoken[0].fail("synthesis-failed");
    c.spoken[0].end();
    expect(c.handlers.onError).toHaveBeenCalledTimes(1);
    expect(c.handlers.onEnd).not.toHaveBeenCalled();
  });
});

describe("voiceAvailability", () => {
  it("is unknown until the browser has loaded its voice list (Chrome loads it asynchronously)", () => {
    expect(voiceAvailability([])).toBe("unknown");
  });

  it("is vietnamese with a local Vietnamese voice, missing otherwise", () => {
    expect(voiceAvailability([{ lang: "en-US" }, { lang: "vi-VN", localService: true }])).toBe("vietnamese");
    expect(voiceAvailability([{ lang: "en-US" }])).toBe("missing");
    expect(voiceAvailability([{ lang: "vi-VN", localService: false }])).toBe("missing");
  });
});

describe("read-aloud never sends the interpretation anywhere (FR-UI-016, R5)", () => {
  const files = [
    "components/reading/read-aloud.tsx",
    "components/reading/read-aloud-state.ts",
    "components/reading/speech-player.ts",
    "components/reading/speech-queue.ts",
    "lib/i18n/read-aloud.ts",
  ];

  it("has no network call, beacon, socket or API client import", () => {
    for (const file of files) {
      const source = readFileSync(fileURLToPath(new URL(`../../../../${file}`, import.meta.url)), "utf8");
      expect(source, file).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|api-client/);
      expect(source.startsWith("// Implements: FR-UI-016"), file).toBe(true);
    }
  });
});
