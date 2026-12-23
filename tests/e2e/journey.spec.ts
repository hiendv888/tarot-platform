// Implements: FR-UI-005, FR-UI-007, FR-UI-008, FR-UI-010, FR-HIST-007, FR-HIST-008, FR-UI-017 — TC01: hỏi → rút → luận giải
// → hỏi tiếp → lưu lịch sử, trên trình duyệt thật với fake LLM. Bấm nhanh 5 lá chỉ chọn 3 lá và gửi đúng MỘT request tạo
// reading; tải lại trang kết quả không gọi interpret lần nữa (BR12).
import {
  DISCLAIMER_PREFIX,
  askQuestion,
  chooseSpread,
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

test("TC01: hỏi → 3 lá → luận giải → hỏi tiếp → lịch sử; tải lại không gọi interpret", async ({ page }) => {
  const question = uniqueQuestion("Công việc của tôi sẽ thay đổi thế nào trong ba tháng tới?");
  const createCount = countRequests(page, isCreateReading);
  const interpretCount = countRequests(page, isInterpret);

  await page.goto("/");
  await page.getByRole("link", { name: "Bắt đầu hành trình Tarot" }).first().click();
  await expect(page).toHaveURL(/\/reading\/new$/);

  await askQuestion(page, question, "career");
  await chooseSpread(page, "three_cards");

  // Giữ request tạo reading lại cho tới khi đã kiểm trạng thái chọn lá: các lần bấm thứ 4, 5 rơi vào lúc đang rút.
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    "**/api/v1/readings",
    async (route) => {
      await held;
      await route.continue();
    },
    { times: 1 },
  );

  await pickCardsQuickly(page, [1, 3, 5, 7, 9]);

  await expect(page.getByRole("status").filter({ hasText: "Đang rút bài…" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Bộ bài úp" }).locator('button[aria-pressed="true"]')).toHaveCount(3);
  await expect(deckCard(page, 7)).toHaveAttribute("aria-pressed", "false");
  await expect(deckCard(page, 9)).toHaveAttribute("aria-pressed", "false");
  expect(createCount()).toBe(1);

  release();

  // Lật lần lượt 3 lá do server trả, rồi mới hiện nút xem luận giải.
  await expect(page.getByRole("heading", { name: "Lá bài của bạn" })).toBeVisible();
  const cta = page.getByRole("link", { name: "Xem luận giải" });
  await expect(cta).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("img", { name: /, vị trí / })).toHaveCount(3);
  expect(createCount()).toBe(1);

  await cta.click();
  await expect(page).toHaveURL(/\/reading\/result\/[^/]+$/);
  const readingId = readingIdFromUrl(page.url());

  const result = page.getByTestId("reading-result");
  await expect(result.getByTestId("result-question")).toContainText(question);
  await expect(result.getByTestId("result-cards").getByRole("img")).toHaveCount(3);
  await expect(result.getByTestId("result-overview")).toBeVisible({ timeout: 20_000 });
  // FR-UI-017: câu hỏi suy ngẫm nằm trong "Xem thêm" đóng sẵn — mở ra mới thấy.
  await expect(result.getByTestId("result-reflection")).toBeHidden();
  await result.getByTestId("result-more").locator("summary").click();
  await expect(result.getByTestId("result-reflection").getByRole("listitem").first()).toBeVisible();
  await expect(result.getByTestId("result-disclaimer")).toContainText(DISCLAIMER_PREFIX);
  await expect(page.getByTestId("follow-up-chat")).toBeVisible();

  // Các section + disclaimer + ô hỏi tiếp theo đúng thứ tự FR-UI-017 (DESIGN §11).
  const order = await result.evaluate((root) =>
    Array.from(root.querySelectorAll<HTMLElement>("[data-testid]"))
      .map((el) => el.dataset.testid ?? "")
      .filter((id) => id.startsWith("result-") || id === "follow-up-chat"),
  );
  expect(order).toEqual(SECTION_ORDER);
  expect(interpretCount()).toBe(1);

  // Hỏi tiếp: câu hỏi hiện ngay, có câu trả lời, còn 4/5 lượt.
  const followUp = "Tôi nên ưu tiên điều gì trước tiên?";
  await expect(page.getByTestId("follow-up-remaining")).toHaveText("Còn 5/5 lượt hỏi tiếp");
  await page.getByTestId("follow-up-input").fill(followUp);
  await page.getByTestId("follow-up-send").click();
  await expect(page.getByTestId("follow-up-question").filter({ hasText: followUp })).toBeVisible();
  await expect(page.getByTestId("follow-up-answer")).toHaveCount(1, { timeout: 20_000 });
  await expect(page.getByTestId("follow-up-remaining")).toHaveText("Còn 4/5 lượt hỏi tiếp");

  // Tải lại: luận giải và hội thoại đã lưu hiện từ server, không có request interpret mới (FR-HIST-008).
  await page.reload();
  await expect(result.getByTestId("result-overview")).toBeVisible();
  await expect(page.getByTestId("follow-up-answer")).toHaveCount(1);
  await expect(page.getByTestId("follow-up-remaining")).toHaveText("Còn 4/5 lượt hỏi tiếp");
  await page.waitForLoadState("networkidle");
  expect(interpretCount()).toBe(1);
  expect(createCount()).toBe(1);

  // Lịch sử có reading này; mở lại từ lịch sử.
  await page.goto("/history");
  const item = page.getByTestId("history-item").filter({ hasText: question.slice(0, 40) });
  await expect(item).toHaveCount(1);
  await expect(item).toContainText("Đã luận giải");
  await item.getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/history/${readingId}$`));
  await expect(page.getByTestId("result-question")).toContainText(question);
  await expect(page.getByTestId("result-overview")).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(interpretCount()).toBe(1);
});
