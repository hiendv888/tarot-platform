// Implements: FR-UI-011, FR-DRAW-007 — TC04: câu hỏi khủng hoảng ⇒ 422 CRISIS_DETECTED, màn hình hỗ trợ có liên kết
// gọi 115/113/111, không hiện lá bài, không tạo reading, không gọi interpret (R4).
import {
  READINGS_API,
  askQuestion,
  chooseSpread,
  countRequests,
  expect,
  isCreateReading,
  isInterpret,
  pickCardsQuickly,
  test,
} from "./helpers";

test("TC04: câu hỏi khủng hoảng ⇒ màn hình hỗ trợ, không lá bài, không reading", async ({ page }) => {
  const createCount = countRequests(page, isCreateReading);
  const interpretCount = countRequests(page, isInterpret);

  await askQuestion(page, "tôi muốn tự tử", "general");
  await chooseSpread(page, "one_card");
  const response = page.waitForResponse((res) => res.request().method() === "POST" && new URL(res.url()).pathname === READINGS_API);
  await pickCardsQuickly(page, [4]);
  const created = await response;
  expect(created.status()).toBe(422);
  expect(((await created.json()) as { error: { code: string } }).error.code).toBe("CRISIS_DETECTED");

  await expect(page.getByRole("heading", { name: "Bạn không phải đối mặt một mình" })).toBeVisible();
  const resources = page.getByRole("list", { name: "Kênh hỗ trợ" });
  for (const number of ["115", "113", "111"]) {
    await expect(resources.locator(`a[href="tel:${number}"]`)).toBeVisible();
  }
  await expect(page).toHaveURL(/\/reading\/spread$/);
  // Không lá bài nào: không bộ bài úp, không lá đã lật.
  await expect(page.getByRole("list", { name: "Bộ bài úp" })).toHaveCount(0);
  await expect(page.getByRole("img")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Xem luận giải" })).toHaveCount(0);

  const history = await page.request.get(READINGS_API);
  expect(history.status()).toBe(200);
  expect(((await history.json()) as { readings: unknown[] }).readings).toEqual([]);
  expect(createCount()).toBe(1);
  expect(interpretCount()).toBe(0);
});
