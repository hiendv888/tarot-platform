// Implements: FR-ADM-001
// Kiểm lại Basic auth ở page/route admin (defense in depth sau proxy.ts) với credential từ lib/config.
import { getConfig } from "@/lib/config";
import { checkBasicAuth, type AdminAuthResult } from "./admin-auth";

export function checkAdminRequest(authorization: string | null): AdminAuthResult {
  const cfg = getConfig();
  return checkBasicAuth(authorization, { username: cfg.adminUsername, password: cfg.adminPassword });
}
