// Implements: FR-UI-012, FR-READ-020 — hỗ trợ đặt câu hỏi ở /reading/new trên trình duyệt thật: câu hỏi mẫu đổi theo
// chủ đề và bấm để điền, gợi ý câu hỏi mở không chặn, ô bối cảnh tuỳ chọn được giữ qua bước chọn trải bài, gửi trong
// POST /api/v1/readings và hiển thị lại ở trang kết quả. Fake LLM (AI_PROVIDER=fake), không gọi OpenAI thật.
import AxeBuilder from "@axe-core/playwright";
import { READINGS_API, TOPIC_LABEL, chooseSpread, expect, pickCardsQuickly, test } from "./helpers";

const SAMPLE_GROUP = (topic: string) => new RegExp(`Gợi ý cho chủ đề ${topic}`);

test("câu hỏi mẫu theo chủ đề, gợi ý câu hỏi mở, bối cảnh đi tới trang kết quả", async ({ page }) => {
  await page.goto("/reading/new");
  await page.getByRole("button", { name: "Bỏ qua", exact: true }).click();

  const questionBox = page.getByRole("textbox", { name: "Câu hỏi của bạn" });
  const generalSamples = page.getByRole("group", { name: SAMPLE_GROUP(TOPIC_LABEL.general) }).getByRole("button");
  await expect(generalSamples).toHaveCount(3);

  // Đổi chủ đề ⇒ đổi bộ câu hỏi mẫu; chip có vùng chạm ≥ 44 px.
  await page.locator("label").filter({ hasText: TOPIC_LABEL.love }).click();
  const loveSamples = page.getByRole("group", { name: SAMPLE_GROUP(TOPIC_LABEL.love) }).getByRole("button");
  await expect(loveSamples).toHaveCount(3);
  await expect(page.getByRole("group", { name: SAMPLE_GROUP(TOPIC_LABEL.general) })).toHaveCount(0);
  for (const box of await Promise.all((await loveSamples.all()).map((chip) => chip.boundingBox()))) {
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }

  // Bấm câu mẫu ⇒ điền vào ô câu hỏi (thay nội dung đang có).
  await questionBox.fill("Nội dung cũ");
  const firstSample = (await loveSamples.first().textContent())?.trim() ?? "";
  expect(firstSample.length).toBeGreaterThan(20);
  await loveSamples.first().click();
  await expect(questionBox).toHaveValue(firstSample);

  // Câu hỏi có/không ⇒ gợi ý câu hỏi mở, nhưng vẫn tiếp tục được (FR-UI-012).
  await questionBox.fill("Có nên nghỉ việc không?");
  await expect(page.getByText(/câu hỏi mở/)).toBeVisible();

  const context = `Mình làm ở công ty hiện tại ba năm, đã thử xin chuyển nhóm, mong tìm hướng đi rõ hơn (mã ${Date.now().toString(36)}).`;
  const contextBox = page.getByRole("textbox", { name: "Bối cảnh (không bắt buộc)" });
  await contextBox.fill(context);
  await expect(page.getByText(`${context.length}/500`)).toBeVisible();

  await page.getByRole("button", { name: "Tiếp tục chọn trải bài" }).click();
  await expect(page).toHaveURL(/\/reading\/spread$/);

  // Bối cảnh được giữ qua bước chọn trải bài cùng câu hỏi. (Next giữ trang /reading/new ẩn trong DOM sau khi chuyển
  // trang, nên tìm đúng ô tóm tắt `dd` thay vì mọi text khớp.)
  await expect(page.locator("dd").filter({ hasText: context })).toBeVisible();
  await chooseSpread(page, "one_card");

  const request = page.waitForRequest((req) => req.method() === "POST" && new URL(req.url()).pathname === READINGS_API);
  await pickCardsQuickly(page, [2]);
  const body = (await request).postDataJSON() as Record<string, unknown>;
  expect(body).toEqual({ question: "Có nên nghỉ việc không?", topic: "love", spread_type: "one_card", context });

  await expect(page).toHaveURL(/\/reading\/result\/[^/]+$/, { timeout: 20_000 });
  await expect(page.getByTestId("reading-context")).toContainText(context);
});

test("không nhập bối cảnh ⇒ request không có context, trang kết quả không có khối bối cảnh", async ({ page }) => {
  await page.goto("/reading/new");
  await page.getByRole("button", { name: "Bỏ qua", exact: true }).click();
  await page.getByRole("textbox", { name: "Câu hỏi của bạn" }).fill("Mình cần tập trung vào điều gì trong tuần này?");
  await page.getByRole("button", { name: "Tiếp tục chọn trải bài" }).click();
  await expect(page).toHaveURL(/\/reading\/spread$/);
  await chooseSpread(page, "one_card");

  const request = page.waitForRequest((req) => req.method() === "POST" && new URL(req.url()).pathname === READINGS_API);
  await pickCardsQuickly(page, [3]);
  expect(Object.keys((await request).postDataJSON() as Record<string, unknown>).sort()).toEqual([
    "question",
    "spread_type",
    "topic",
  ]);

  await expect(page).toHaveURL(/\/reading\/result\/[^/]+$/, { timeout: 20_000 });
  await expect(page.getByTestId("result-overview")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("reading-context")).toHaveCount(0);
});

test("form câu hỏi có câu hỏi mẫu, gợi ý và bối cảnh: axe không có vi phạm critical/serious", async ({ page }) => {
  await page.goto("/reading/new");
  await page.getByRole("button", { name: "Bỏ qua", exact: true }).click();
  await page.getByRole("textbox", { name: "Câu hỏi của bạn" }).fill("Anh ấy có quay lại không?");
  await expect(page.getByText(/câu hỏi mở/)).toBeVisible();
  await page.getByRole("textbox", { name: "Bối cảnh (không bắt buộc)" }).fill("Chia tay hai tháng.");
  const { violations } = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa"]).analyze();
  const serious = violations
    .filter((v) => v.impact === "critical" || v.impact === "serious")
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
  expect(serious).toEqual([]);
});
