// Implements: FR-DRAW-008 — "Rút lá bài hôm nay" hai lần trong cùng ngày (giờ VN) dẫn tới đúng một reading.
import { expect, readingIdFromUrl, test } from "./helpers";

test("lá bài hôm nay: bấm hai lần trong ngày ⇒ cùng một reading", async ({ page }) => {
  const drawDaily = async (): Promise<string> => {
    await page.goto("/");
    await page.getByTestId("daily-card-button").click();
    await expect(page).toHaveURL(/\/reading\/result\/[^/]+$/);
    await expect(page.getByTestId("result-cards").getByRole("img")).toHaveCount(1);
    await expect(page.getByTestId("result-question")).toContainText("Lá bài hôm nay");
    return readingIdFromUrl(page.url());
  };

  const first = await drawDaily();
  const second = await drawDaily();
  expect(second).toBe(first);

  await page.goto("/history");
  await expect(page.getByTestId("history-item")).toHaveCount(1);
});
