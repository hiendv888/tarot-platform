// Implements: FR-UI-009, FR-UI-006 — NFR-A11Y-001/002: axe-core (WCAG 2 A/AA) không có vi phạm critical/serious trên
// trang chủ, /reading/new, /cards, trang lá, trang kết quả; luồng trải bài hoàn thành chỉ bằng Tab/Enter/Space.
import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { createReadingViaApi, expect, test, uniqueQuestion } from "./helpers";

async function expectNoSeriousViolations(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  const serious = violations
    .filter((v) => v.impact === "critical" || v.impact === "serious")
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
  expect(serious, `axe ${page.url()}`).toEqual([]);
}

test.describe("axe: 0 vi phạm critical/serious", () => {
  for (const path of ["/", "/reading/new", "/cards", "/cards/the-fool"]) {
    test(`trang ${path}`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator("main")).toBeVisible();
      await page.waitForLoadState("networkidle");
      await expectNoSeriousViolations(page);
    });
  }

  test("trang kết quả đã luận giải", async ({ page }) => {
    const reading = await createReadingViaApi(page.request, {
      question: uniqueQuestion("Tôi nên tập trung vào điều gì trong công việc?"),
      topic: "career",
      spread_type: "three_cards",
    });
    await page.goto(`/reading/result/${reading.id}`);
    await expect(page.getByTestId("result-overview")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("follow-up-input")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expectNoSeriousViolations(page);
  });
});

/** Nhấn Tab cho tới khi `target` nhận focus (tối đa `max` lần). */
async function tabTo(page: Page, target: Locator, max = 60): Promise<void> {
  for (let i = 0; i < max; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) return;
    await page.keyboard.press("Tab");
  }
  await expect(target, `không Tab tới được phần tử sau ${max} lần`).toBeFocused();
}

test.describe("bàn phím", () => {
  test.skip(({ isMobile }) => isMobile, "luồng Tab/Enter/Space kiểm trên desktop");

  test("luồng /reading/new → spread → kết quả chỉ bằng Tab/Enter/Space", async ({ page }) => {
    const question = uniqueQuestion("Mối quan hệ của tôi cần điều gì?");
    await page.goto("/reading/new");

    await tabTo(page, page.getByRole("button", { name: "Bỏ qua", exact: true }));
    await page.keyboard.press("Enter");

    const textarea = page.getByRole("textbox", { name: "Câu hỏi của bạn" });
    await tabTo(page, textarea);
    await page.keyboard.type(question);

    // Tab vào nhóm chủ đề: radio đang chọn ("Tổng quan") nhận focus, Space giữ lựa chọn đó.
    const topic = page.getByRole("radio", { name: "Tổng quan" });
    await tabTo(page, topic);
    await page.keyboard.press("Space");
    await expect(topic).toBeChecked();

    await tabTo(page, page.getByRole("button", { name: "Tiếp tục chọn trải bài" }));
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/reading\/spread$/);

    // Nhóm radio kiểu trải bài (FR-UI-014): Tab vào radio đầu tiên, mũi tên xuống chọn "Ba lá", Tab tới nút tiếp tục.
    await tabTo(page, page.getByRole("radio", { name: /^Một lá/ }));
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("radio", { name: /^Ba lá/ })).toBeChecked();
    await tabTo(page, page.getByRole("button", { name: "Tiếp tục chọn lá" }));
    await page.keyboard.press("Enter");
    await expect(page.getByRole("list", { name: "Bộ bài úp" })).toBeVisible();

    for (const n of [3, 4, 5]) {
      const card = page.getByRole("button", { name: `Lá bài số ${n}`, exact: true });
      await tabTo(page, card);
      await page.keyboard.press(n === 4 ? "Space" : "Enter");
    }

    await expect(page.getByRole("heading", { name: "Lá bài của bạn" })).toBeVisible();
    const cta = page.getByRole("link", { name: "Xem luận giải" });
    await expect(cta).toBeVisible({ timeout: 15_000 });
    await tabTo(page, cta);
    await page.keyboard.press("Enter");

    await expect(page).toHaveURL(/\/reading\/result\/[^/]+$/);
    await expect(page.getByTestId("result-question")).toContainText(question);
    await expect(page.getByTestId("result-overview")).toBeVisible({ timeout: 20_000 });

    // Ô hỏi tiếp cũng dùng được bằng bàn phím.
    const input = page.getByTestId("follow-up-input");
    await tabTo(page, input, 120);
    await page.keyboard.type("Tôi nên bắt đầu từ đâu?");
    await tabTo(page, page.getByTestId("follow-up-send"));
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("follow-up-answer")).toHaveCount(1, { timeout: 20_000 });
  });
});
