// Implements: FR-UI-006 — trình duyệt bật `prefers-reduced-motion: reduce` ⇒ sau khi rút, mặt lá hiện ngay (không chờ
// animation lật), nút "Xem luận giải" có ngay, không có nút "Bỏ qua hiệu ứng".
import { askQuestion, chooseSpread, expect, pickCardsQuickly, test, uniqueQuestion } from "./helpers";

test.use({ reducedMotion: "reduce" });

test("reduced motion: lá hiện mặt trước ngay sau khi rút", async ({ page }) => {
  await askQuestion(page, uniqueQuestion("Tôi nên chú ý điều gì trong tuần này?"), "general");
  await chooseSpread(page, "three_cards");
  await expect(page.getByRole("button", { name: "Bỏ qua hiệu ứng" })).toHaveCount(0);
  await pickCardsQuickly(page, [2, 6, 10]);

  await expect(page.getByRole("heading", { name: "Lá bài của bạn" })).toBeVisible();
  // Lịch lật thường cần ~2.4 giây cho 3 lá; ở chế độ giảm chuyển động mọi lá phải lật xong gần như tức thì.
  const quick = { timeout: 1_000 };
  await expect(page.getByRole("img", { name: /, vị trí / })).toHaveCount(3, quick);
  await expect(page.getByRole("img", { name: /^Lá úp/ })).toHaveCount(0, quick);
  await expect(page.getByRole("link", { name: "Xem luận giải" })).toBeVisible(quick);
  await expect(page.getByRole("button", { name: "Bỏ qua hiệu ứng" })).toHaveCount(0);
  // Không có phần tử 3D đang quay (CardFlip ở chế độ tức thì không render motion.span).
  expect(await page.locator(".transform-3d").count()).toBe(0);
});
