// Implements: FR-UI-006, FR-USER-007 — công tắc "Giảm chuyển động": bật/tắt ghi `tarot.reduceMotion` (hook đọc ngay,
// cùng tab) rồi best-effort PATCH preferences (401 khi chưa có session thì bỏ qua); render là switch truy cập được
// trên /reading/new (bước chuẩn bị) và /history.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { HistoryList } from "@/components/history/history-list";
import { ReduceMotionToggle } from "@/components/motion/reduce-motion-toggle";
import { toggleReduceMotion } from "@/components/motion/reduce-motion-setting";
import {
  REDUCE_MOTION_EVENT,
  REDUCE_MOTION_STORAGE_KEY,
  getReducedMotionSnapshot,
  type MotionEnvironment,
} from "@/components/motion/use-reduced-motion";
import { clientFailure, type ApiResult } from "@/components/reading/api-client";
import { PreparationStep } from "@/components/reading/preparation-step";

function fakeEnv(opts: { storageThrows?: boolean } = {}) {
  const store = new Map<string, string>();
  const events: string[] = [];
  const env: MotionEnvironment = {
    matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    localStorage: {
      getItem: (key) => {
        if (opts.storageThrows) throw new Error("SecurityError");
        return store.get(key) ?? null;
      },
      setItem: (key, value) => {
        if (opts.storageThrows) throw new Error("SecurityError");
        store.set(key, value);
      },
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: (event) => {
      events.push(event.type);
      return true;
    },
  };
  return { env, store, events };
}

const ok: ApiResult<unknown> = { ok: true, status: 200, data: { reduceMotion: true } };

describe("reduce motion toggle: state", () => {
  it("turning it on stores the preference, notifies this tab, and PATCHes the server once", async () => {
    const { env, store, events } = fakeEnv();
    const save = vi.fn<(value: boolean) => Promise<ApiResult<unknown>>>(async () => ok);
    const step = toggleReduceMotion(false, { env, save });
    expect(step).toMatchObject({ next: true, savedLocally: true });
    expect(store.get(REDUCE_MOTION_STORAGE_KEY)).toBe("true");
    expect(events).toContain(REDUCE_MOTION_EVENT);
    expect(getReducedMotionSnapshot(env)).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(true);
    await expect(step.synced).resolves.toBe("saved");
  });

  it("turning it off stores false (motion comes back unless the OS asks to reduce)", () => {
    const { env, store } = fakeEnv();
    const save = vi.fn<(value: boolean) => Promise<ApiResult<unknown>>>(async () => ok);
    const step = toggleReduceMotion(true, { env, save });
    expect(step.next).toBe(false);
    expect(store.get(REDUCE_MOTION_STORAGE_KEY)).toBe("false");
    expect(getReducedMotionSnapshot(env)).toBe(false);
    expect(save).toHaveBeenCalledWith(false);
  });

  it("ignores 401 when the browser has no session yet", async () => {
    const { env } = fakeEnv();
    const save = async () => clientFailure("UNAUTHORIZED", 401);
    await expect(toggleReduceMotion(false, { env, save }).synced).resolves.toBe("skipped");
  });

  it("reports other server errors as a failed sync without throwing", async () => {
    const { env } = fakeEnv();
    await expect(
      toggleReduceMotion(false, { env, save: async () => clientFailure("NETWORK_ERROR", 0) }).synced,
    ).resolves.toBe("failed");
    await expect(
      toggleReduceMotion(false, {
        env,
        save: async () => {
          throw new Error("boom");
        },
      }).synced,
    ).resolves.toBe("failed");
  });

  it("tells the UI when the browser blocks storage", () => {
    const { env } = fakeEnv({ storageThrows: true });
    const step = toggleReduceMotion(false, { env, save: async () => ok });
    expect(step.savedLocally).toBe(false);
  });
});

describe("reduce motion toggle: render", () => {
  const switchTag = (html: string) => html.match(/<button\b[^>]*role="switch"[^>]*>/)?.[0];

  it("is a labelled switch, off until the client reads the stored preference", () => {
    const html = renderToStaticMarkup(<ReduceMotionToggle />);
    const tag = switchTag(html);
    expect(tag).toBeDefined();
    expect(tag).toContain('aria-checked="false"');
    expect(tag).toContain('type="button"');
    expect(tag).toContain('data-testid="reduce-motion-toggle"');
    const id = tag!.match(/\sid="([^"]+)"/)?.[1];
    expect(id).toBeDefined();
    expect(html).toContain(`for="${id}"`);
    expect(html).toContain("Giảm chuyển động");
  });

  it("has a compact link-style variant whose accessible name is the visible label", () => {
    const html = renderToStaticMarkup(<ReduceMotionToggle appearance="link" />);
    expect(switchTag(html)).toBeDefined();
    expect(html).toMatch(/role="switch"[^>]*><span>Giảm chuyển động<\/span>/);
  });

  it("appears in the /reading/new preparation step header", () => {
    const html = renderToStaticMarkup(<PreparationStep onContinue={() => {}} />);
    expect(switchTag(html)).toBeDefined();
    expect(html.indexOf('role="switch"')).toBeLessThan(html.indexOf("Tôi đã sẵn sàng"));
  });

  it("appears on /history, with or without a session", () => {
    for (const hasSession of [true, false]) {
      const html = renderToStaticMarkup(
        <HistoryList initialPage={{ readings: [], next_cursor: null }} hasSession={hasSession} />,
      );
      expect(switchTag(html), String(hasSession)).toBeDefined();
      expect(html).toContain("Cài đặt hiển thị");
    }
  });
});
