// Implements: FR-UI-005 — đọc câu hỏi nháp (sessionStorage['tarot.draft']) cho trang static shell.
// Lúc prerender/hydrate chưa có sessionStorage ⇒ `undefined` ("chưa biết"), tránh lệch markup server/client.
"use client";

import { useSyncExternalStore } from "react";
import { DRAFT_STORAGE_KEY, browserSessionStorage, readDraft, type ReadingDraft } from "@/components/reading/draft";

// useSyncExternalStore cần snapshot ổn định: cache theo chuỗi gốc, chỉ parse lại khi chuỗi đổi.
let cachedRaw: string | null | undefined;
let cachedDraft: ReadingDraft | null = null;

function readRaw(): string | null {
  const storage = browserSessionStorage();
  if (!storage) return null;
  try {
    return storage.getItem(DRAFT_STORAGE_KEY);
  } catch {
    // Storage bị chặn: coi như không có nháp — trang hiển thị lối về /reading/new.
    return null;
  }
}

function getSnapshot(): ReadingDraft | null {
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedDraft = readDraft(browserSessionStorage());
  }
  return cachedDraft;
}

function getServerSnapshot(): undefined {
  return undefined;
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

/** `undefined`: chưa đọc được (server/hydrate); `null`: không có nháp hợp lệ; còn lại: nháp đã validate. */
export function useStoredDraft(): ReadingDraft | null | undefined {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
