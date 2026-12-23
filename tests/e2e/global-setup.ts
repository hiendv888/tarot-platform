// Implements: FR-OPS-001 — mỗi lần chạy e2e bắt đầu từ DB sạch (giữ deck seed), độc lập với lần chạy trước.
import { resetUserData } from "./db";

export default async function globalSetup(): Promise<void> {
  await resetUserData();
}
