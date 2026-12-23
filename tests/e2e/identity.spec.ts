// Implements: FR-USER-001, FR-HIST-007, FR-HIST-009, FR-SEC-005 — định danh ẩn danh bằng cookie HttpOnly: tải lại giữ
// lịch sử, xoá cookie ⇒ lịch sử rỗng; xoá một reading phải xác nhận ("Huỷ" không gửi DELETE); xoá toàn bộ dữ liệu chỉ
// bật khi gõ đúng XOA và xoá thật khỏi DB (TC09).
import { readingRowCount } from "./db";
import { READINGS_API, createReadingViaApi, expect, test, uniqueQuestion } from "./helpers";

const SESSION_COOKIE = "tarot_sid";

test("tải lại giữ lịch sử; cookie session là HttpOnly", async ({ page, context }) => {
  const question = uniqueQuestion("Gia đình tôi cần điều gì lúc này?");
  await createReadingViaApi(page.request, { question, topic: "family" });

  const cookie = (await context.cookies()).find((c) => c.name === SESSION_COOKIE);
  expect(cookie, "cookie session").toBeDefined();
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe("Lax");

  await page.goto("/history");
  await expect(page.getByTestId("history-item").filter({ hasText: question.slice(0, 30) })).toHaveCount(1);
  // HttpOnly: script trên trang không đọc được token session.
  expect(await page.evaluate(() => document.cookie)).not.toContain(SESSION_COOKIE);
  await page.reload();
  await expect(page.getByTestId("history-item").filter({ hasText: question.slice(0, 30) })).toHaveCount(1);
});

test("xoá cookie ⇒ trình duyệt thành người dùng mới, lịch sử rỗng", async ({ page, context }) => {
  const question = uniqueQuestion("Tài chính của tôi tháng này thế nào?");
  const reading = await createReadingViaApi(page.request, { question, topic: "finance" });
  await page.goto("/history");
  await expect(page.getByTestId("history-item")).toHaveCount(1);

  await context.clearCookies();
  await page.goto("/history");
  await expect(page.getByTestId("history-empty")).toBeVisible();
  await expect(page.getByTestId("history-list")).toHaveCount(0);
  expect(await page.content()).not.toContain(question);
  expect((await page.request.get(`${READINGS_API}/${reading.id}`)).status()).toBe(404);
});

test("xoá một reading: Huỷ không gửi DELETE; Xoá gửi đúng một DELETE và xoá thật", async ({ page }) => {
  const keep = await createReadingViaApi(page.request, { question: uniqueQuestion("Reading giữ lại?") });
  const drop = await createReadingViaApi(page.request, { question: uniqueQuestion("Reading sẽ bị xoá?") });
  const deletes: string[] = [];
  page.on("request", (req) => {
    if (req.method() === "DELETE") deletes.push(new URL(req.url()).pathname);
  });

  await page.goto("/history");
  await expect(page.getByTestId("history-item")).toHaveCount(2);
  const target = page.getByTestId("history-item").filter({ hasText: drop.question.slice(-12) });

  await target.getByTestId("history-delete").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByTestId("history-delete-cancel").click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("history-item")).toHaveCount(2);
  expect(deletes).toEqual([]);

  await target.getByTestId("history-delete").click();
  await page.getByRole("dialog").getByTestId("history-delete-confirm").click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByTestId("history-item")).toHaveCount(1);
  await expect(page.getByTestId("history-item")).toContainText(keep.question.slice(-12));
  expect(deletes).toEqual([`${READINGS_API}/${drop.id}`]);
  expect(await readingRowCount(drop.id)).toBe(0);
  expect(await readingRowCount(keep.id)).toBeGreaterThan(0);

  await page.reload();
  await expect(page.getByTestId("history-item")).toHaveCount(1);
});

test("xoá toàn bộ dữ liệu chỉ bật khi gõ XOA, xoá thật và trả về trạng thái rỗng", async ({ page, context }) => {
  const reading = await createReadingViaApi(page.request, { question: uniqueQuestion("Tôi nên học thêm kỹ năng gì?") });
  await page.goto("/history");
  await expect(page.getByTestId("history-item")).toHaveCount(1);

  await page.getByTestId("delete-all-data").click();
  const dialog = page.getByRole("dialog");
  const confirm = dialog.getByTestId("delete-all-confirm");
  await expect(confirm).toBeDisabled();
  await dialog.getByTestId("delete-all-input").fill("XO");
  await expect(confirm).toBeDisabled();
  await dialog.getByTestId("delete-all-input").fill("xoa");
  await expect(confirm).toBeDisabled();
  await dialog.getByTestId("delete-all-input").fill("XOA");
  await expect(confirm).toBeEnabled();
  await confirm.click();

  await expect(page.getByTestId("history-empty")).toBeVisible();
  expect((await context.cookies()).find((c) => c.name === SESSION_COOKIE && c.value !== "")).toBeUndefined();
  expect(await readingRowCount(reading.id)).toBe(0);
});
