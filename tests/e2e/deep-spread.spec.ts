// Implements: FR-UI-014, FR-UI-015, FR-UI-016, FR-DRAW-010, FR-DRAW-011, FR-UI-017 — trải bài chuyên sâu trên trình duyệt thật với
// fake LLM (AI_PROVIDER=fake): chọn spread trong nhóm "Chuyên sâu", "Rút ngẫu nhiên tất cả" gửi đúng MỘT request với body
// chỉ có question/topic/spread_type (R1), 10 lá lật theo hình Thập tự Celtic, trang kết quả có đủ 10 nhãn vị trí và mọi
// phần luận giải, không cuộn ngang ở 360 px và 320 px; lịch sử hiện đủ 10 thumbnail ở 320 px; Ngã rẽ (5 lá) chọn tay.
import AxeBuilder from "@axe-core/playwright";
import type { Page, Request, TestInfo } from "@playwright/test";
import {
  DISCLAIMER_PREFIX,
  READINGS_API,
  askQuestion,
  countRequests,
  deckCard,
  expect,
  isCreateReading,
  isInterpret,
  pickCardsQuickly,
  readingIdFromUrl,
  test,
  uniqueQuestion,
} from "./helpers";

const CELTIC_LABELS = [
  "Hiện trạng",
  "Thách thức",
  "Điều hướng tới",
  "Nền tảng",
  "Quá khứ gần",
  "Tương lai gần",
  "Bản thân",
  "Môi trường xung quanh",
  "Hy vọng và lo sợ",
  "Kết quả tiềm năng",
];
const CROSSROADS_LABELS = [
  "Bạn đang đứng ở đâu",
  "Hướng thứ nhất",
  "Cái giá của hướng thứ nhất",
  "Hướng thứ hai",
  "Cái giá của hướng thứ hai",
];
const SECTION_ORDER = [
  "result-question",
  "result-overview",
  "result-cards",
  "result-card-meanings",
  "result-advice",
  "result-more",
  "result-story",
  "result-opportunities",
  "result-challenges",
  "result-reflection",
  "result-disclaimer",
  "follow-up-chat",
];
const AI_CARD_HEADING = "Luận giải cho câu hỏi của bạn";
const DEEP_NOTE = "Luận giải dài hơn, có thể mất 30–60 giây.";
const FLIPPED_CARD = /(Xuôi|Ngược), vị trí /;

/** Chọn spread trong nhóm "Chuyên sâu" rồi sang bộ lá úp. */
async function chooseDeepSpread(page: Page, name: RegExp): Promise<void> {
  const deep = page.getByRole("group", { name: "Chuyên sâu" });
  await deep.getByRole("radio", { name }).check();
  await expect(page.getByText(/^Đã chọn: /)).toBeVisible();
  await page.getByRole("button", { name: "Tiếp tục chọn lá" }).click();
  await expect(page.getByRole("list", { name: "Bộ bài úp" })).toBeVisible();
}

function waitForCreateRequest(page: Page): Promise<Request> {
  return page.waitForRequest((req) => isCreateReading(req.method(), new URL(req.url()).pathname));
}

/** Bề rộng nội dung trang (px) — lớn hơn bề rộng viewport nghĩa là có cuộn ngang. */
function pageScrollWidth(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth);
}

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await page.screenshot({ path: testInfo.outputPath(`${testInfo.project.name}-${name}.png`), fullPage: true });
}

async function expectNoSeriousA11yViolations(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  const serious = violations
    .filter((v) => v.impact === "critical" || v.impact === "serious")
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
  expect(serious, `axe ${page.url()}`).toEqual([]);
}

test("Thập tự Celtic: 'Rút ngẫu nhiên tất cả' → 1 POST, 10 lá, kết quả đủ phần, không cuộn ngang ở 360 px", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const question = uniqueQuestion("Mình nên nhìn toàn cảnh chuyện đổi nghề năm tới thế nào?");
  const createCount = countRequests(page, isCreateReading);
  const interpretCount = countRequests(page, isInterpret);

  await askQuestion(page, question, "career");

  // FR-UI-014: 8 lựa chọn chia hai nhóm, mỗi lựa chọn là radio thật.
  await expect(page.getByRole("group", { name: "Nhanh" }).getByRole("radio")).toHaveCount(3);
  await expect(page.getByRole("group", { name: "Chuyên sâu" }).getByRole("radio")).toHaveCount(5);
  await expect(page.getByRole("button", { name: "Tiếp tục chọn lá" })).toBeDisabled();
  await shot(page, testInfo, "spread-picker");
  await chooseDeepSpread(page, /^Thập tự Celtic/);
  await expect(page.getByText(DEEP_NOTE)).toBeVisible();

  // FR-UI-015 Given: đã chọn tay 2 lá, rồi "Rút ngẫu nhiên tất cả" chọn nốt 8 lá.
  await pickCardsQuickly(page, [3, 8]);
  await expect(page.getByRole("status").filter({ hasText: "Đã chọn 2/10 lá" })).toBeVisible();

  // Giữ request tạo reading lại để kiểm trạng thái bộ chọn khi đã đủ 10 lá.
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    `**${READINGS_API}`,
    async (route) => {
      await held;
      await route.continue();
    },
    { times: 1 },
  );
  const request = waitForCreateRequest(page);
  const drawAll = page.getByRole("button", { name: "Rút ngẫu nhiên tất cả" });
  await drawAll.click();

  const deck = page.getByRole("list", { name: "Bộ bài úp" });
  await expect(deck.locator('button[aria-pressed="true"]')).toHaveCount(10);
  await expect(deckCard(page, 3)).toHaveAttribute("aria-pressed", "true");
  await expect(deckCard(page, 8)).toHaveAttribute("aria-pressed", "true");
  await expect(drawAll).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("status").filter({ hasText: "Đang rút bài…" })).toBeVisible();
  await shot(page, testInfo, "celtic-pick-draw-all");
  // Bấm lại khi đã khoá: không có request thứ hai.
  await drawAll.click({ force: true });

  // R1, FR-DRAW-011: body chỉ có câu hỏi, chủ đề, spread (không nhập bối cảnh ⇒ không có `context`), không có trường lá.
  const body = (await request).postDataJSON() as Record<string, unknown>;
  expect(body).toEqual({ question, topic: "career", spread_type: "celtic_cross" });
  expect(createCount()).toBe(1);
  release();

  // Lật lần lượt 10 lá server trả trong bố cục Thập tự Celtic, rồi tự chuyển sang trang kết quả.
  await expect(page.getByRole("heading", { name: "Lá bài của bạn" })).toBeVisible();
  await expect(page.locator('[data-layout="celtic_cross"] [data-position]')).toHaveCount(10);
  await expect(page.getByRole("link", { name: "Xem luận giải" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("img", { name: FLIPPED_CARD })).toHaveCount(10);
  await expect(page).toHaveURL(/\/reading\/result\/[^/]+$/, { timeout: 20_000 });
  const readingId = readingIdFromUrl(page.url());
  expect(createCount()).toBe(1);

  // Trang kết quả: 10 ô vị trí có nhãn, mỗi ô một lá đã lật.
  const result = page.getByTestId("reading-result");
  const cards = result.getByTestId("result-cards");
  await expect(cards.locator('[data-layout="celtic_cross"]')).toBeVisible();
  await expect(cards.locator("[data-position]")).toHaveCount(10);
  for (const label of CELTIC_LABELS) await expect(cards.getByText(label, { exact: true })).toBeVisible();
  await expect(cards.getByRole("img", { name: FLIPPED_CARD })).toHaveCount(10);

  // Luận giải đủ phần (fake provider), mỗi lá có phần luận giải riêng (ý chính mở sẵn, phần còn lại sau "Đọc thêm"),
  // đúng thứ tự FR-UI-017: câu chuyện/cơ hội/thách thức/suy ngẫm nằm trong "Xem thêm" đóng sẵn.
  await expect(result.getByTestId("result-overview")).toBeVisible({ timeout: 30_000 });
  await expect(result.getByTestId("result-advice")).toBeVisible();
  const more = result.getByTestId("result-more");
  await expect(more).not.toHaveAttribute("open");
  await more.locator("summary").click();
  for (const id of ["result-story", "result-opportunities", "result-challenges", "result-reflection"]) {
    await expect(result.getByTestId(id)).toBeVisible();
  }
  await expect(result.getByTestId("result-card-meanings").getByText(AI_CARD_HEADING, { exact: true })).toHaveCount(10);
  await expect(result.getByTestId("card-analysis-more")).toHaveCount(10);
  await expect(result.getByTestId("result-disclaimer")).toContainText(DISCLAIMER_PREFIX);
  await expect(page.getByTestId("follow-up-chat")).toBeVisible();
  const order = await result.evaluate((root) =>
    Array.from(root.querySelectorAll<HTMLElement>("[data-testid]"))
      .map((el) => el.dataset.testid ?? "")
      .filter((id) => id.startsWith("result-") || id === "follow-up-chat"),
  );
  expect(order).toEqual(SECTION_ORDER);
  expect(interpretCount()).toBe(1);

  // FR-UI-016: có speechSynthesis ⇒ nút "Nghe luận giải" ngay trước phần luận giải; không có ⇒ không có nút.
  const speechSupported = await page.evaluate(() => "speechSynthesis" in window && typeof SpeechSynthesisUtterance === "function");
  if (speechSupported) {
    const readAloud = page.getByTestId("read-aloud");
    await expect(readAloud.getByRole("button", { name: "Nghe luận giải" })).toBeVisible();
    const before = await readAloud.evaluate((el) => {
      const meanings = document.querySelector('[data-testid="result-card-meanings"]');
      return meanings !== null && Boolean(el.compareDocumentPosition(meanings) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(before).toBe(true);
  } else {
    await expect(page.getByTestId("read-aloud")).toHaveCount(0);
  }

  // Từ 640 px: chữ thập 6 lá (lá 2 nằm ngang) và cột 4 lá bên phải, lá 7 dưới cùng tới lá 10 trên cùng.
  const viewport = page.viewportSize();
  if (viewport && viewport.width >= 640) {
    const box = async (key: string) => {
      const b = await cards.locator(`[data-position="${key}"]`).getByRole("img").boundingBox();
      if (!b) throw new Error(`không thấy lá ở vị trí ${key}`);
      return b;
    };
    const [challenge, present, nearFuture, self, outcome] = await Promise.all(
      ["challenge", "present", "near_future", "self", "outcome"].map(box),
    );
    expect(challenge.width).toBeGreaterThan(challenge.height);
    expect(Math.abs(challenge.x + challenge.width / 2 - (present.x + present.width / 2))).toBeLessThan(2);
    expect(self.x).toBeGreaterThan(nearFuture.x + nearFuture.width);
    expect(outcome.y).toBeLessThan(self.y);
  }
  await page.waitForLoadState("networkidle");
  await expectNoSeriousA11yViolations(page);
  await shot(page, testInfo, "celtic-result");

  // FR-UI-015: không cuộn ngang ở 360 px.
  await page.setViewportSize({ width: 360, height: 800 });
  await expect.poll(() => pageScrollWidth(page)).toBeLessThanOrEqual(360);
  await shot(page, testInfo, "celtic-result-360");
  await page.setViewportSize({ width: 320, height: 800 });
  await expect.poll(() => pageScrollWidth(page)).toBeLessThanOrEqual(320);
  await shot(page, testInfo, "celtic-result-320");

  // Lịch sử: mục có tên spread và đủ 10 thumbnail, không cuộn ngang ở 320 px.
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/history");
  const item = page.getByTestId("history-item").filter({ has: page.locator(`a[href="/history/${readingId}"]`) });
  await expect(item).toHaveCount(1);
  await expect(item).toContainText("Thập tự Celtic");
  await expect(item.getByRole("list", { name: "Các lá" }).getByRole("img")).toHaveCount(10);
  await expect.poll(() => pageScrollWidth(page)).toBeLessThanOrEqual(320);
  await shot(page, testInfo, "history-320");
  expect(interpretCount()).toBe(1);
});

test("Ngã rẽ (5 lá): chọn tay đủ 5 lá → 1 POST, lưới 5 vị trí có nhãn, chờ luận giải báo tới một phút", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const question = uniqueQuestion("Mình đang phân vân giữa hai lời mời làm việc, nên cân nhắc điều gì?");
  const createCount = countRequests(page, isCreateReading);

  await askQuestion(page, question, "career");
  await chooseDeepSpread(page, /^Ngã rẽ/);
  await expect(page.getByText(DEEP_NOTE)).toBeVisible();

  const request = waitForCreateRequest(page);
  await pickCardsQuickly(page, [2, 6, 10, 14, 18]);
  const body = (await request).postDataJSON() as Record<string, unknown>;
  expect(body).toEqual({ question, topic: "career", spread_type: "crossroads" });

  // Giữ interpret lại để thấy câu chờ của spread chuyên sâu (FR-UI-014).
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    "**/api/v1/readings/*/interpret",
    async (route) => {
      await held;
      await route.continue();
    },
    { times: 1 },
  );

  await expect(page.getByRole("heading", { name: "Lá bài của bạn" })).toBeVisible();
  await expect(page.locator('[data-layout="grid"] [data-position]')).toHaveCount(5);
  await expect(page).toHaveURL(/\/reading\/result\/[^/]+$/, { timeout: 20_000 });

  await expect(page.getByTestId("interpretation-status")).toContainText("Trải bài chuyên sâu có thể mất tới một phút");
  const cards = page.getByTestId("result-cards");
  await expect(cards.locator('[data-layout="grid"] [data-position]')).toHaveCount(5);
  for (const label of CROSSROADS_LABELS) await expect(cards.getByText(label, { exact: true })).toBeVisible();
  await expect(cards.getByRole("img", { name: FLIPPED_CARD })).toHaveCount(5);
  release();

  await expect(page.getByTestId("result-overview")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("result-card-meanings").getByText(AI_CARD_HEADING, { exact: true })).toHaveCount(5);
  expect(createCount()).toBe(1);

  await page.setViewportSize({ width: 360, height: 800 });
  await expect.poll(() => pageScrollWidth(page)).toBeLessThanOrEqual(360);
  await shot(page, testInfo, "crossroads-result-360");
});
