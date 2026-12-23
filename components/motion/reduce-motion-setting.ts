// Implements: FR-UI-006, FR-USER-007 — bật/tắt preference "giảm chuyển động" từ công tắc trên giao diện.
// Ghi `tarot.reduceMotion` ở trình duyệt trước (hook `useReducedMotion` đọc ngay trong cùng tab qua sự kiện), rồi
// best-effort PATCH `users.preferences.reduceMotion` ở server. 401 (trình duyệt chưa có session) bỏ qua; lỗi khác chỉ
// được báo về, không chặn — preference ở trình duyệt mới là thứ quyết định hiệu ứng. Logic thuần, test không cần DOM.
import { setReduceMotionPreference, type MotionEnvironment } from "@/components/motion/use-reduced-motion";
import type { ApiResult } from "@/components/reading/api-client";

/** `saved` = server đã lưu; `skipped` = chưa có session (401); `failed` = lỗi khác, bỏ qua. */
export type ReduceMotionSync = "saved" | "skipped" | "failed";

export type ReduceMotionToggleDeps = {
  env: MotionEnvironment;
  /** Gửi preference lên server — `updatePreferences({ reduceMotion })` ở production. */
  save: (value: boolean) => Promise<ApiResult<unknown>>;
};

export type ReduceMotionToggleStep = {
  next: boolean;
  /** `false` khi trình duyệt chặn localStorage: hiệu ứng không đổi, UI báo cho người dùng. */
  savedLocally: boolean;
  /** Kết quả đồng bộ lên server; không bao giờ reject. */
  synced: Promise<ReduceMotionSync>;
};

export function toggleReduceMotion(current: boolean, deps: ReduceMotionToggleDeps): ReduceMotionToggleStep {
  const next = !current;
  const savedLocally = setReduceMotionPreference(deps.env, next);
  return { next, savedLocally, synced: syncToServer(next, deps.save) };
}

async function syncToServer(value: boolean, save: ReduceMotionToggleDeps["save"]): Promise<ReduceMotionSync> {
  try {
    const result = await save(value);
    if (result.ok) return "saved";
    return result.status === 401 ? "skipped" : "failed";
  } catch {
    // `updatePreferences` không ném theo thiết kế; nhánh này giữ hợp đồng "không reject" cho mọi `save` được inject.
    return "failed";
  }
}
