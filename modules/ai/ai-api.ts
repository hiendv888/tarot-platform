// Implements: FR-READ-001, FR-READ-013, FR-READ-018
// Facade cho route handler: cấp getDb(), cấu hình AI và provider (lazy) để app/ không import lib/db hay
// provider-factory (DESIGN §7, R9). `userId` truyền vào luôn là id lấy từ session, không bao giờ từ request.
import { aiConfig, getConfig } from "@/lib/config";
import { getDb } from "@/lib/db";
import { askFollowUp, type FollowUpArgs } from "./follow-up-service";
import { interpretReading, type InterpretArgs, type InterpretDeps } from "./interpretation-service";
import { getProvider } from "./provider-factory";

function runtimeDeps(): InterpretDeps {
  const cfg = getConfig();
  return { db: getDb(), ai: aiConfig(cfg), provider: () => getProvider(cfg) };
}

export const aiApi = {
  interpret: (args: InterpretArgs) => interpretReading(runtimeDeps(), args),
  followUp: (args: FollowUpArgs) => askFollowUp(runtimeDeps(), args),
};
