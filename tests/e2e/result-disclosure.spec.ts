// Implements: FR-UI-017 — trang kết quả thu gọn trên trình duyệt thật (fake LLM): ở 360 px màn hình đầu thấy thông điệp
// chính; "Đọc thêm" từng lá và "Xem thêm" (câu chuyện, cơ hội, thách thức, suy ngẫm) đóng sẵn, ý chính từng lá và lời
// khuyên mở sẵn; mở/đóng bằng bàn phím và trình đọc màn hình nhận trạng thái mở/đóng (cây accessibility của Chromium);
// axe không có vi phạm critical/serious khi đã mở hết; chi tiết lịch sử cùng bố cục.
import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { createReadingViaApi, expect, test, uniqueQuestion } from "./helpers";

async function interpretedReading(page: Page): Promise<string> {
  const reading = await createReadingViaApi(page.request, {
    question: uniqueQuestion("Công việc của tôi tháng tới sẽ ra sao?"),
    topic: "career",
    spread_type: "three_cards",
  });
  return reading.id;
}

/** Chờ luận giải xong: "Xem thêm" chỉ có khi luận giải đã sẵn sàng. */
async function waitForInterpretation(page: Page): Promise<void> {
  await expect(page.getByTestId("result-more")).toBeAttached({ timeout: 20_000 });
}

/** Trạng thái "expanded" mà Chromium báo cho trình đọc màn hình về một phần tử (null: không có thuộc tính này). */
async function axExpanded(page: Page, selector: string): Promise<boolean | null> {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = await cdp.send("DOM.getDocument", { depth: 0 });
    const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector });
    const { nodes } = await cdp.send("Accessibility.getPartialAXTree", { nodeId, fetchRelatives: false });
    const expanded = nodes[0]?.properties?.find((p) => p.name === "expanded");
    return expanded ? Boolean(expanded.value.value) : null;
  } finally {
    await cdp.detach();
  }
}

/** Nhấn Tab cho tới khi `target` nhận focus (tối đa `max` lần). */
async function tabTo(page: Page, target: Locator, max = 80): Promise<void> {
  for (let i = 0; i < max; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) return;
    await page.keyboard.press("Tab");
  }
  await expect(target, `không Tab tới được phần tử sau ${max} lần`).toBeFocused();
}

async function expectNoSeriousViolations(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  const serious = violations
    .filter((v) => v.impact === "critical" || v.impact === "serious")
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
  expect(serious, `axe ${page.url()}`).toEqual([]);
}

const MORE = '[data-testid="result-more"] > summary';
const FIRST_CARD_MORE = '[data-testid="card-analysis-more"] > summary';

test("360 px: màn hình đầu thấy thông điệp chính; ý chính từng lá và lời khuyên mở sẵn, phần còn lại đóng", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const id = await interpretedReading(page);
  await page.goto(`/reading/result/${id}`);
  await waitForInterpretation(page);

  const overview = page.getByTestId("result-overview");
  await expect(overview.getByRole("heading", { name: "Thông điệp chính" })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  const rect = await overview.locator("p").evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, height: window.innerHeight, scrollY: window.scrollY };
  });
  expect(rect.scrollY).toBe(0);
  expect(rect.top).toBeGreaterThanOrEqual(0);
  expect(rect.bottom, "thông điệp chính nằm trọn trong màn hình đầu ở 360×640").toBeLessThanOrEqual(rect.height);

  // Mở sẵn: ý chính từng lá (nhãn luận giải AI + câu đầu) và lời khuyên.
  const meanings = page.getByTestId("result-card-meanings");
  await expect(meanings.getByText("Luận giải cho câu hỏi của bạn", { exact: true })).toHaveCount(3);
  await expect(page.getByTestId("result-advice")).toBeVisible();

  // Thu gọn: phần còn lại của từng lá và "Xem thêm".
  const cardMore = page.getByTestId("card-analysis-more");
  await expect(cardMore).toHaveCount(3);
  for (const toggle of await cardMore.all()) {
    await expect(toggle).not.toHaveAttribute("open");
    await expect(toggle.locator("p")).toBeHidden();
  }
  await expect(page.getByTestId("result-more")).not.toHaveAttribute("open");
  for (const section of ["result-story", "result-opportunities", "result-challenges", "result-reflection"]) {
    await expect(page.getByTestId(section)).toBeHidden();
  }
  await expect(page.getByTestId("result-disclaimer")).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test.describe("bàn phím và trình đọc màn hình", () => {
  test.skip(({ isMobile }) => isMobile, "luồng Tab/Enter/Space kiểm trên desktop");

  test("mở/đóng 'Đọc thêm' và 'Xem thêm' bằng Tab + Enter/Space, trạng thái expanded đổi theo", async ({ page }) => {
    const id = await interpretedReading(page);
    await page.goto(`/reading/result/${id}`);
    await waitForInterpretation(page);
    await page.waitForLoadState("networkidle");

    // "Đọc thêm" của lá đầu: tên riêng theo lá, Enter mở, Space đóng.
    const cardMore = page.getByTestId("card-analysis-more").first();
    const cardSummary = cardMore.locator("summary");
    await expect(cardSummary).toContainText("Đọc thêm");
    await expect(cardSummary).toContainText(/phân tích lá .+, vị trí /);
    expect(await axExpanded(page, FIRST_CARD_MORE)).toBe(false);
    await tabTo(page, cardSummary);
    await page.keyboard.press("Enter");
    await expect(cardMore).toHaveAttribute("open", "");
    await expect(cardMore.locator("p")).toBeVisible();
    expect(await axExpanded(page, FIRST_CARD_MORE)).toBe(true);
    await page.keyboard.press("Space");
    await expect(cardMore).not.toHaveAttribute("open");
    expect(await axExpanded(page, FIRST_CARD_MORE)).toBe(false);

    // "Xem thêm": Tab tới, Enter mở cả bốn phần, Space đóng.
    const more = page.getByTestId("result-more");
    const moreSummary = more.locator("summary");
    await expect(moreSummary).toContainText("Xem thêm");
    expect(await axExpanded(page, MORE)).toBe(false);
    await tabTo(page, moreSummary);
    await page.keyboard.press("Enter");
    await expect(more).toHaveAttribute("open", "");
    expect(await axExpanded(page, MORE)).toBe(true);
    await expect(page.getByTestId("result-story")).toBeVisible();
    await expect(page.getByTestId("result-opportunities").getByRole("listitem").first()).toBeVisible();
    await expect(page.getByTestId("result-challenges").getByRole("listitem").first()).toBeVisible();
    await expect(page.getByTestId("result-reflection").getByRole("listitem").first()).toBeVisible();
    await page.keyboard.press("Space");
    await expect(more).not.toHaveAttribute("open");
    expect(await axExpanded(page, MORE)).toBe(false);
    await expect(page.getByTestId("result-story")).toBeHidden();
  });
});

test("axe: 0 vi phạm critical/serious khi mọi vùng thu gọn đã mở", async ({ page }) => {
  const id = await interpretedReading(page);
  await page.goto(`/reading/result/${id}`);
  await waitForInterpretation(page);
  await expect(page.getByTestId("follow-up-input")).toBeVisible();
  for (const summary of await page.locator('[data-testid="card-analysis-more"] > summary, [data-testid="result-more"] > summary').all()) {
    await summary.click();
  }
  await expect(page.getByTestId("result-reflection")).toBeVisible();
  await expect(page.locator('[data-testid="card-analysis-more"][open]')).toHaveCount(3);
  await page.waitForLoadState("networkidle");
  await expectNoSeriousViolations(page);
});

test("chi tiết lịch sử dùng cùng bố cục thu gọn", async ({ page }) => {
  const id = await interpretedReading(page);
  await page.goto(`/reading/result/${id}`);
  await waitForInterpretation(page);
  await page.goto(`/history/${id}`);
  await waitForInterpretation(page);
  const order = await page.getByTestId("reading-result").evaluate((root) =>
    Array.from(root.querySelectorAll<HTMLElement>("[data-testid]"))
      .map((el) => el.dataset.testid ?? "")
      .filter((testId) => testId.startsWith("result-")),
  );
  expect(order.indexOf("result-overview")).toBeLessThan(order.indexOf("result-cards"));
  expect(order.indexOf("result-advice")).toBeLessThan(order.indexOf("result-more"));
  await expect(page.getByTestId("result-more")).not.toHaveAttribute("open");
  await expect(page.getByTestId("card-analysis-more")).toHaveCount(3);
  await expect(page.getByTestId("result-advice")).toBeVisible();
});
