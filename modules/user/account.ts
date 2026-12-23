// Implements: FR-USER-004, FR-USER-007, FR-SEC-005, FR-USER-002
// Facade cho route handler: lấy PrismaClient qua getDb() để app/ không import lib/db (DESIGN §7, R9).
// `userId` truyền vào luôn là id lấy từ session (lib/http/session), không bao giờ từ request.
import { getDb } from "@/lib/db";
import type { PreferencesPatch } from "./preferences";
import { deleteUserData, getUserProfile, updatePreferences } from "./user-service";

export const account = {
  profile: (userId: string) => getUserProfile(getDb(), userId),
  updatePreferences: (userId: string, patch: PreferencesPatch) => updatePreferences(getDb(), userId, patch),
  deleteAllData: (userId: string) => deleteUserData(getDb(), userId),
};
