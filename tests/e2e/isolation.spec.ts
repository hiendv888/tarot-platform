// Implements: FR-HIST-002, FR-HIST-008 — TC05: trình duyệt B (cookie riêng) mở URL reading của A ⇒ trang 404, HTML
// không chứa câu hỏi của A; mọi endpoint /api/v1/readings/{idA} trả 404 giống hệt UUID ngẫu nhiên; A vẫn còn reading (R9).
import { randomUUID } from "node:crypto";
import { NOT_FOUND_TITLE, READINGS_API, createReadingViaApi, expect, test, uniqueQuestion } from "./helpers";

test("TC05: B không xem, không sửa, không xoá được reading của A", async ({ page, browser }) => {
  const questionA = uniqueQuestion("Chuyện tình cảm riêng của A sẽ đi về đâu?");
  const readingA = await createReadingViaApi(page.request, { question: questionA, topic: "love", spread_type: "three_cards" });

  // A là owner: thấy reading của mình.
  await page.goto(`/reading/result/${readingA.id}`);
  await expect(page.getByTestId("result-question")).toContainText(questionA);

  const contextB = await browser.newContext();
  try {
    const pageB = await contextB.newPage();
    // B có session thật của riêng mình (không phải "chưa có cookie").
    await createReadingViaApi(pageB.request, { question: uniqueQuestion("Câu hỏi của B về công việc?"), topic: "career" });

    for (const path of [`/reading/result/${readingA.id}`, `/history/${readingA.id}`]) {
      await pageB.goto(path);
      await expect(pageB.getByRole("heading", { name: NOT_FOUND_TITLE })).toBeVisible();
      await expect(pageB.getByTestId("reading-result")).toHaveCount(0);
      expect(await pageB.content()).not.toContain(questionA);
    }

    const randomPath = `${READINGS_API}/${randomUUID()}`;
    const aPath = `${READINGS_API}/${readingA.id}`;
    const followUpBody = { question: "Cho tôi biết thêm", idempotency_key: randomUUID() };
    const interpretBody = { idempotency_key: randomUUID() };
    const calls: [string, (path: string) => ReturnType<typeof pageB.request.get>][] = [
      ["GET", (p) => pageB.request.get(p)],
      ["GET messages", (p) => pageB.request.get(`${p}/messages`)],
      ["POST interpret", (p) => pageB.request.post(`${p}/interpret`, { data: interpretBody })],
      ["POST follow-up", (p) => pageB.request.post(`${p}/follow-up`, { data: followUpBody })],
      ["DELETE", (p) => pageB.request.delete(p)],
    ];
    for (const [name, call] of calls) {
      const other = await call(aPath);
      const random = await call(randomPath);
      expect(other.status(), `${name} reading của A`).toBe(404);
      expect(random.status(), `${name} UUID ngẫu nhiên`).toBe(404);
      const body = await other.text();
      expect(body, `${name}: body giống hệt UUID ngẫu nhiên`).toBe(await random.text());
      expect(body).not.toContain(questionA);
    }
  } finally {
    await contextB.close();
  }

  // DELETE của B không chạm reading của A.
  const stillThere = await page.request.get(`${READINGS_API}/${readingA.id}`);
  expect(stillThere.status()).toBe(200);
  expect(((await stillThere.json()) as { question: string }).question).toBe(questionA);
});
