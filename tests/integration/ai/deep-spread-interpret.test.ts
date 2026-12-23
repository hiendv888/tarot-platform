// Implements: FR-READ-022, FR-READ-023 — luận giải spread chuyên sâu (Ngã rẽ 5 lá, Thập tự Celtic 10 lá) dùng ngân sách
// theo số lá và mô tả vị trí từ SPREAD_CONFIG; không rơi vào TOKEN_BUDGET_EXCEEDED với dữ liệu lá thật.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { interpretReading, type InterpretDeps } from "@/modules/ai/interpretation-service";
import { FakeProvider } from "@/modules/ai/providers/fake-provider";
import { INTERPRETATION_PROMPT_VERSION } from "@/modules/ai/prompts/interpretation.prompt";
import { createReading } from "@/modules/reading/reading-service";
import { SPREAD_CONFIG } from "@/modules/reading/spread-config";
import { closeDb, resetDb, testDb } from "@/tests/helpers/db";
import { noSleep, testAiConfig, testModelFor } from "@/tests/helpers/reading-fixtures";

const db = testDb();
const IP = "198.51.100.91";

beforeEach(() => resetDb(db));
afterAll(closeDb);

async function interpretSpread(spread: "crossroads" | "celtic_cross") {
  const user = await db.user.create({ data: {} });
  const reading = await createReading(db, {
    userId: user.id, ip: IP, question: "Mối quan hệ và công việc của tôi sẽ đi về đâu?", topic: "love", spreadType: spread,
  });
  const fake = FakeProvider.auto({ modelFor: testModelFor });
  const deps: InterpretDeps = { db, provider: () => fake, ai: testAiConfig(), sleep: noSleep, random: () => 0 };
  const res = await interpretReading(deps, { readingId: reading.id, userId: user.id, ip: IP, idempotencyKey: `deep-${spread}` });
  return { res, fake, reading };
}

describe("deep spread interpretation", () => {
  it("interprets a 10-card Celtic Cross with the 10-card budget and position roles", async () => {
    const { res, fake } = await interpretSpread("celtic_cross");
    expect(res).toMatchObject({ status: "completed" });
    expect(fake.calls).toBe(1);
    const req = fake.lastRequest!;
    expect(req.maxOutputTokens).toBe(5000);
    expect(req.timeoutMs).toBe(110_000);
    expect((req.input.match(/<card /g) ?? []).length).toBe(10);
    for (const p of SPREAD_CONFIG.celtic_cross.positions) expect(req.input, p.key).toContain(`Vai trò vị trí: ${p.hint}`);
    expect(req.input).toContain("Độ dài phân tích mỗi lá: 2–3 câu");
    const row = await db.reading.findFirstOrThrow({ where: { spreadType: "celtic_cross" } });
    expect(row).toMatchObject({ status: "COMPLETED", promptVersion: INTERPRETATION_PROMPT_VERSION });
  });

  it("interprets a 5-card crossroads with the 4–6 card budget", async () => {
    const { res, fake } = await interpretSpread("crossroads");
    expect(res).toMatchObject({ status: "completed" });
    expect(fake.lastRequest!.maxOutputTokens).toBe(3500);
    expect(fake.lastRequest!.input).toContain("Độ dài phân tích mỗi lá: 3–4 câu");
  });
});
