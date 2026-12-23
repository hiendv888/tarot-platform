// Implements: FR-UI-006 — giảm chuyển động khi `prefers-reduced-motion: reduce` HOẶC preference `reduceMotion`.
"use client";

import { useSyncExternalStore } from "react";

export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
export const REDUCE_MOTION_STORAGE_KEY = "tarot.reduceMotion";
/** Sự kiện trong cùng tab khi preference đổi (sự kiện `storage` chỉ bắn ở tab khác). */
export const REDUCE_MOTION_EVENT = "tarot:reduce-motion";

type MediaQueryLike = {
  matches: boolean;
  addEventListener(type: "change", listener: () => void): void;
  removeEventListener(type: "change", listener: () => void): void;
};

/** Phần của `window` mà logic này dùng — tách ra để test không cần DOM. */
export type MotionEnvironment = {
  matchMedia?: (query: string) => MediaQueryLike;
  localStorage: { getItem(key: string): string | null; setItem(key: string, value: string): void };
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
  dispatchEvent(event: Event): boolean;
};

export type ReducedMotionInputs = {
  mediaReduce: boolean;
  storedPreference: boolean;
  /** Preference do caller truyền (vd. từ `users.preferences.reduceMotion`). Chỉ có thể BẬT giảm chuyển động. */
  preference?: boolean;
};

/** OR thuần: không input nào được ép bật animation khi một nguồn khác yêu cầu giảm. */
export function shouldReduceMotion({ mediaReduce, storedPreference, preference }: ReducedMotionInputs): boolean {
  return mediaReduce || storedPreference || preference === true;
}

export function parseStoredPreference(raw: string | null): boolean {
  return raw === "true" || raw === "1";
}

export function readStoredPreference(env: MotionEnvironment): boolean {
  try {
    return parseStoredPreference(env.localStorage.getItem(REDUCE_MOTION_STORAGE_KEY));
  } catch {
    // localStorage bị chặn (chế độ riêng tư, cookie bị tắt): coi như chưa đặt preference.
    return false;
  }
}

function readMediaReduce(env: MotionEnvironment): boolean {
  return typeof env.matchMedia === "function" && env.matchMedia(REDUCED_MOTION_QUERY).matches;
}

export function getReducedMotionSnapshot(env: MotionEnvironment): boolean {
  return shouldReduceMotion({ mediaReduce: readMediaReduce(env), storedPreference: readStoredPreference(env) });
}

export function subscribeReducedMotion(env: MotionEnvironment, onChange: () => void): () => void {
  const media = typeof env.matchMedia === "function" ? env.matchMedia(REDUCED_MOTION_QUERY) : null;
  media?.addEventListener("change", onChange);
  env.addEventListener("storage", onChange);
  env.addEventListener(REDUCE_MOTION_EVENT, onChange);
  return () => {
    media?.removeEventListener("change", onChange);
    env.removeEventListener("storage", onChange);
    env.removeEventListener(REDUCE_MOTION_EVENT, onChange);
  };
}

/** Ghi preference ở trình duyệt này. Trả `false` khi storage bị chặn — caller tự báo cho người dùng. */
export function setReduceMotionPreference(env: MotionEnvironment, value: boolean): boolean {
  try {
    env.localStorage.setItem(REDUCE_MOTION_STORAGE_KEY, value ? "true" : "false");
  } catch {
    return false;
  }
  env.dispatchEvent(new Event(REDUCE_MOTION_EVENT));
  return true;
}

const subscribe = (onChange: () => void) => subscribeReducedMotion(window, onChange);
const getSnapshot = () => getReducedMotionSnapshot(window);
// Khi prerender chưa biết thiết lập của người dùng: giả định GIẢM chuyển động, render bản tĩnh.
// Sau hydrate, nếu người dùng không yêu cầu giảm, animation mới bắt đầu.
const getServerSnapshot = () => true;

/**
 * `true` khi phải tắt hạt sáng, glow chuyển động, animation lật (FR-UI-006).
 * @param preference preference bổ sung từ caller; chỉ bật được giảm chuyển động, không tắt được.
 */
export function useReducedMotion(preference?: boolean): boolean {
  const system = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return system || preference === true;
}

const getStoredSnapshot = () => readStoredPreference(window);
const getMediaSnapshot = () => readMediaReduce(window);
// Công tắc chưa biết preference khi prerender: hiện "tắt", cập nhật ngay sau hydrate.
const getServerOff = () => false;

/** Trạng thái cho công tắc "Giảm chuyển động": preference đã lưu ở trình duyệt và thiết lập của hệ điều hành. */
export function useReduceMotionSetting(): { stored: boolean; system: boolean } {
  const stored = useSyncExternalStore(subscribe, getStoredSnapshot, getServerOff);
  const system = useSyncExternalStore(subscribe, getMediaSnapshot, getServerOff);
  return { stored, system };
}
