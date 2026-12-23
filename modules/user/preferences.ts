// Implements: FR-USER-007
// Cài đặt người dùng lưu trong `users.preferences` (JSONB). Chỉ hai key được phép.
import { z } from "zod";

import { SPREAD_TYPES as ALL_SPREADS, type SpreadType } from "@/modules/reading/spread-config";

const SPREAD_TYPES = ALL_SPREADS as [SpreadType, ...SpreadType[]];

/** Body của PATCH /users/me/preferences: strict — key lạ (kể cả `user_id`) → 400 VALIDATION_ERROR. */
export const preferencesPatchSchema = z.strictObject({
  reduceMotion: z.boolean().optional(),
  defaultSpread: z.enum(SPREAD_TYPES).optional(),
});

export type PreferencesPatch = z.infer<typeof preferencesPatchSchema>;
export type Preferences = PreferencesPatch;

// Khi đọc ra: bỏ key lạ và giá trị sai kiểu thay vì lỗi, để dữ liệu cũ không làm hỏng /users/me.
const storedPreferencesSchema = z.object({
  reduceMotion: z.boolean().optional().catch(undefined),
  defaultSpread: z.enum(SPREAD_TYPES).optional().catch(undefined),
});

export function readPreferences(value: unknown): Preferences {
  const parsed = storedPreferencesSchema.safeParse(value);
  if (!parsed.success) return {};
  const out: Preferences = {};
  if (parsed.data.reduceMotion !== undefined) out.reduceMotion = parsed.data.reduceMotion;
  if (parsed.data.defaultSpread !== undefined) out.defaultSpread = parsed.data.defaultSpread;
  return out;
}
