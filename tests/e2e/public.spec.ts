// Implements: FR-DECK-010, FR-CONT-005, FR-SEC-004, FR-UI-002 — trang public trên bản build production: lọc thư viện lá
// theo tên không dấu, sitemap đủ 82 URL, header bảo mật có mặt, không cuộn ngang ở bề rộng 360 px.
import { createReadingViaApi, expect, test, uniqueQuestion } from "./helpers";

test("/cards: lọc 'kho' (không dấu) hiện The Fool", async ({ page }) => {
  await page.goto("/cards");
  const search = page.getByRole("searchbox", { name: "Tìm lá bài theo tên" });
  await search.fill("kho");
  const fool = page.getByRole("link", { name: /Chàng Khờ\s*The Fool/ });
  await expect(fool).toBeVisible();
  await expect(page.getByText(/^Đang hiển thị \d+ lá\.$/)).not.toHaveText("Đang hiển thị 78 lá.");
  await fool.click();
  await expect(page).toHaveURL(/\/cards\/the-fool$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Chàng Khờ");
});

test("/sitemap.xml có đúng 82 URL (4 trang + 78 lá)", async ({ request }) => {
  const res = await request.get("/sitemap.xml");
  expect(res.status()).toBe(200);
  const xml = await res.text();
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  expect(locs).toHaveLength(82);
  expect(new Set(locs).size).toBe(82);
  expect(locs.filter((loc) => /\/cards\/[a-z0-9-]+$/.test(loc))).toHaveLength(78);
  expect(locs.some((loc) => /\/(history|reading|admin|api)\b/.test(loc))).toBe(false);
});

test("header bảo mật có trên trang và API", async ({ request }) => {
  for (const path of ["/", "/cards/the-fool", "/api/v1/tarot/cards"]) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
    const headers = res.headers();
    expect(headers["content-security-policy"], path).toContain("default-src 'self'");
    expect(headers["content-security-policy"], path).toContain("frame-ancestors 'none'");
    expect(headers["content-security-policy"], path).not.toContain("unsafe-eval");
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["x-frame-options"], path).toBe("DENY");
    expect(headers["referrer-policy"], path).toBe("strict-origin-when-cross-origin");
  }
});

test.describe("không cuộn ngang ở 360 px", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test("các trang chính", async ({ page }) => {
    const reading = await createReadingViaApi(page.request, {
      question: uniqueQuestion("Một câu hỏi rất dài để kiểm tra bố cục trên màn hình hẹp của điện thoại di động?"),
      spread_type: "three_cards",
    });
    const paths = [
      "/",
      "/reading/new",
      "/reading/spread",
      "/cards",
      "/cards/the-fool",
      "/history",
      "/about",
      "/privacy",
      `/reading/result/${reading.id}`,
    ];
    for (const path of paths) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(width, `scrollWidth ${path}`).toBeLessThanOrEqual(360);
    }
  });
});
