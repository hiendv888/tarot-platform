// Implements: FR-UI-006 — reduced motion = media query `prefers-reduced-motion: reduce` HOẶC preference.
import { describe, expect, it, vi } from "vitest";
import {
  REDUCED_MOTION_QUERY,
  REDUCE_MOTION_STORAGE_KEY,
  getReducedMotionSnapshot,
  parseStoredPreference,
  readStoredPreference,
  setReduceMotionPreference,
  shouldReduceMotion,
  subscribeReducedMotion,
  type MotionEnvironment,
} from "@/components/motion/use-reduced-motion";

type Listener = () => void;

function fakeEnv(opts: { reduce?: boolean; stored?: string | null; storageThrows?: boolean } = {}) {
  const mediaListeners = new Set<Listener>();
  const windowListeners = new Map<string, Set<Listener>>();
  const store = new Map<string, string>();
  if (opts.stored != null) store.set(REDUCE_MOTION_STORAGE_KEY, opts.stored);
  const state = { reduce: opts.reduce ?? false };

  const env: MotionEnvironment = {
    matchMedia: vi.fn((query: string) => ({
      matches: query === REDUCED_MOTION_QUERY && state.reduce,
      addEventListener: (_type: "change", l: Listener) => mediaListeners.add(l),
      removeEventListener: (_type: "change", l: Listener) => mediaListeners.delete(l),
    })),
    localStorage: {
      getItem: (key: string) => {
        if (opts.storageThrows) throw new Error("SecurityError");
        return store.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        if (opts.storageThrows) throw new Error("SecurityError");
        store.set(key, value);
      },
    },
    addEventListener: (type: string, l: Listener) => {
      if (!windowListeners.has(type)) windowListeners.set(type, new Set());
      windowListeners.get(type)!.add(l);
    },
    removeEventListener: (type: string, l: Listener) => {
      windowListeners.get(type)?.delete(l);
    },
    dispatchEvent: (event: Event) => {
      windowListeners.get(event.type)?.forEach((l) => l());
      return true;
    },
  };

  return {
    env,
    setReduce(value: boolean) {
      state.reduce = value;
      mediaListeners.forEach((l) => l());
    },
    mediaListenerCount: () => mediaListeners.size,
    windowListenerCount: () =>
      [...windowListeners.values()].reduce((n, set) => n + set.size, 0),
    stored: () => store.get(REDUCE_MOTION_STORAGE_KEY) ?? null,
  };
}

describe("reduced motion decision", () => {
  it("reduces when the media query says reduce", () => {
    expect(shouldReduceMotion({ mediaReduce: true, storedPreference: false })).toBe(true);
  });

  it("reduces when the stored preference is on", () => {
    expect(shouldReduceMotion({ mediaReduce: false, storedPreference: true })).toBe(true);
  });

  it("reduces when the caller passes preference=true", () => {
    expect(
      shouldReduceMotion({ mediaReduce: false, storedPreference: false, preference: true }),
    ).toBe(true);
  });

  it("does not let preference=false force motion on when the OS asks to reduce", () => {
    expect(
      shouldReduceMotion({ mediaReduce: true, storedPreference: false, preference: false }),
    ).toBe(true);
  });

  it("animates only when nothing asks to reduce", () => {
    expect(shouldReduceMotion({ mediaReduce: false, storedPreference: false })).toBe(false);
  });
});

describe("reduced motion stored preference", () => {
  it("parses only explicit true values", () => {
    expect(parseStoredPreference("true")).toBe(true);
    expect(parseStoredPreference("1")).toBe(true);
    expect(parseStoredPreference("false")).toBe(false);
    expect(parseStoredPreference(null)).toBe(false);
    expect(parseStoredPreference("yes please")).toBe(false);
  });

  it("treats a throwing localStorage as no preference", () => {
    const { env } = fakeEnv({ storageThrows: true });
    expect(readStoredPreference(env)).toBe(false);
  });

  it("writes the preference and notifies subscribers in the same tab", () => {
    const fake = fakeEnv();
    const onChange = vi.fn();
    subscribeReducedMotion(fake.env, onChange);

    expect(setReduceMotionPreference(fake.env, true)).toBe(true);
    expect(fake.stored()).toBe("true");
    expect(onChange).toHaveBeenCalled();
    expect(getReducedMotionSnapshot(fake.env)).toBe(true);
  });

  it("reports failure instead of throwing when storage is blocked", () => {
    const { env } = fakeEnv({ storageThrows: true });
    expect(setReduceMotionPreference(env, true)).toBe(false);
  });
});

describe("reduced motion snapshot (mock matchMedia)", () => {
  it("returns true when matchMedia reports prefers-reduced-motion: reduce", () => {
    const { env } = fakeEnv({ reduce: true });
    expect(getReducedMotionSnapshot(env)).toBe(true);
    expect(env.matchMedia).toHaveBeenCalledWith(REDUCED_MOTION_QUERY);
  });

  it("returns false when neither media query nor preference ask to reduce", () => {
    const { env } = fakeEnv({ reduce: false });
    expect(getReducedMotionSnapshot(env)).toBe(false);
  });

  it("returns true from the stored preference even if the media query does not match", () => {
    const { env } = fakeEnv({ reduce: false, stored: "true" });
    expect(getReducedMotionSnapshot(env)).toBe(true);
  });

  it("notifies on media query change and unsubscribes cleanly", () => {
    const fake = fakeEnv({ reduce: false });
    const onChange = vi.fn();
    const unsubscribe = subscribeReducedMotion(fake.env, onChange);

    fake.setReduce(true);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(getReducedMotionSnapshot(fake.env)).toBe(true);

    unsubscribe();
    expect(fake.mediaListenerCount()).toBe(0);
    expect(fake.windowListenerCount()).toBe(0);
  });
});
