// Implements: FR-OPS-001, FR-UI-005, FR-UI-009, FR-HIST-002, FR-UI-014 — tiện ích dùng chung cho e2e: fixture dọn rate limit,
// đi luồng trải bài qua UI (bỏ qua bước chuẩn bị → câu hỏi → chọn spread → bấm lá úp) và tạo reading qua API của chính
// context trình duyệt (cookie session thật, R9). Không bao giờ gửi lá bài lên server (R1).
import { test as base, expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { clearRateLimits } from "./db";

export { expect };

export const test = base.extend<{ freshRateLimits: void }>({
  freshRateLimits: [
    // Playwright đọc fixture phụ thuộc từ destructuring của tham số đầu; fixture này không phụ thuộc fixture nào.
    async ({}, provide) => {
      await clearRateLimits();
      await provide();
    },
    { auto: true },
  ],
});

export type Topic = "love" | "career" | "finance" | "family" | "general";
export type SpreadType =
  | "one_card"
  | "three_cards"
  | "week_ahead"
  | "five_cards"
  | "crossroads"
  | "untangle"
  | "relationship"
  | "celtic_cross";

export const TOPIC_LABEL: Record<Topic, string> = {
  love: "Tình yêu",
  career: "Công việc",
  finance: "Tài chính",
  family: "Gia đình",
  general: "Tổng quan",
};

/** Tên truy cập của radio spread là "<tên> <N> lá" (FR-UI-014). */
export const SPREAD_LABEL: Record<SpreadType, RegExp> = {
  one_card: /^Một lá/,
  three_cards: /^Ba lá/,
  week_ahead: /^Nhịp tuần/,
  five_cards: /^Năm lá/,
  crossroads: /^Ngã rẽ/,
  untangle: /^Gỡ rối/,
  relationship: /^Hai người/,
  celtic_cross: /^Thập tự Celtic/,
};

export const CONTINUE_TO_PICK = "Tiếp tục chọn lá";

export const DISCLAIMER_PREFIX = "Kết quả tarot chỉ mang tính tham khảo";
export const NOT_FOUND_TITLE = "Không tìm thấy trang";
export const READINGS_API = "/api/v1/readings";

/** Câu hỏi khác nhau giữa các test để tìm đúng reading trong lịch sử/HTML. */
export function uniqueQuestion(prefix: string): string {
  return `${prefix} (mã ${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)})`;
}

export const readingIdFromUrl = (url: string): string => {
  const match = /\/(?:reading\/result|history)\/([^/?#]+)/.exec(url);
  if (!match) throw new Error(`URL không chứa reading id: ${url}`);
  return decodeURIComponent(match[1]);
};

/** `/reading/new` → "Bỏ qua" → nhập câu hỏi + chủ đề → "Tiếp tục chọn trải bài" → `/reading/spread`. */
export async function askQuestion(page: Page, question: string, topic: Topic = "career"): Promise<void> {
  await page.goto("/reading/new");
  await page.getByRole("button", { name: "Bỏ qua", exact: true }).click();
  await page.getByRole("textbox", { name: "Câu hỏi của bạn" }).fill(question);
  await page.locator("label").filter({ hasText: TOPIC_LABEL[topic] }).click();
  await expect(page.getByRole("radio", { name: TOPIC_LABEL[topic] })).toBeChecked();
  await page.getByRole("button", { name: "Tiếp tục chọn trải bài" }).click();
  await expect(page).toHaveURL(/\/reading\/spread$/);
}

/** Bước chọn spread là một radiogroup (FR-UI-014): chọn radio rồi bấm "Tiếp tục chọn lá" để tới bộ lá úp. */
export async function chooseSpread(page: Page, spread: SpreadType): Promise<void> {
  await page.getByRole("radio", { name: SPREAD_LABEL[spread] }).check();
  await page.getByRole("button", { name: CONTINUE_TO_PICK }).click();
  await expect(page.getByRole("list", { name: "Bộ bài úp" })).toBeVisible();
}

export function deckCard(page: Page, n: number): Locator {
  return page.getByRole("button", { name: `Lá bài số ${n}`, exact: true });
}

/** Chờ hiệu ứng xuất hiện của bộ bài kết thúc (mọi lá hiện rõ, không còn dịch chuyển). */
export async function waitForDeckSettled(page: Page): Promise<void> {
  const deck = page.getByRole("list", { name: "Bộ bài úp" });
  await expect
    .poll(
      () =>
        deck.evaluate((list) =>
          Array.from(list.children).every((li) => {
            const style = getComputedStyle(li);
            return style.opacity === "1" && ["", "none"].includes((li as HTMLElement).style.transform);
          }),
        ),
      { message: "bộ bài úp phải xuất hiện xong" },
    )
    .toBe(true);
}

/**
 * Điểm trên màn hình mà một cú bấm thật sẽ trúng lá này. Ở desktop bộ bài xếp quạt, lá sau đè lá trước: chỉ dải
 * bên trái của mỗi lá bấm được, nên tìm điểm bằng `elementFromPoint` thay vì bấm vào tâm lá.
 */
export async function visiblePoint(card: Locator): Promise<{ x: number; y: number }> {
  const point = await card.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    for (const fy of [0.5, 0.4, 0.6, 0.3, 0.7]) {
      for (const fx of [0.15, 0.25, 0.1, 0.35, 0.5, 0.65, 0.8]) {
        const x = rect.left + rect.width * fx;
        const y = rect.top + rect.height * fy;
        const hit = document.elementFromPoint(x, y);
        if (hit && el.contains(hit)) return { x, y };
      }
    }
    return null;
  });
  if (!point) throw new Error("không tìm được điểm bấm trúng lá");
  return point;
}

/**
 * Bấm nhanh liên tiếp các lá úp số `numbers` như người dùng thật (chuột vào đúng phần lá nhìn thấy). Mọi toạ độ được
 * tính trước khi bấm lá đầu tiên, nên các lần bấm nối tiếp nhau không chờ gì — kể cả khi bộ chọn đã khoá.
 */
export async function pickCardsQuickly(page: Page, numbers: readonly number[]): Promise<void> {
  await waitForDeckSettled(page);
  // Cuộn để mọi lá cần bấm cùng nằm trong màn hình (di động: lưới nhiều hàng), canh giữa theo chiều dọc.
  await page.evaluate((labels) => {
    const rects = labels.map((label) => {
      const el = document.querySelector(`button[aria-label="${label}"]`);
      if (!el) throw new Error(`không thấy ${label}`);
      return el.getBoundingClientRect();
    });
    const top = Math.min(...rects.map((r) => r.top));
    const bottom = Math.max(...rects.map((r) => r.bottom));
    window.scrollBy({ top: (top + bottom) / 2 - window.innerHeight / 2, behavior: "instant" });
  }, numbers.map((n) => `Lá bài số ${n}`));
  const points = [];
  for (const n of numbers) points.push(await visiblePoint(deckCard(page, n)));
  for (const p of points) await page.mouse.click(p.x, p.y);
}

export type CreatedReading = { id: string; question: string; status: string; cards: unknown[] };

/** Tạo reading qua API bằng cookie của context (tạo session nếu chưa có). Body chỉ có 3 trường (R1). */
export async function createReadingViaApi(
  request: APIRequestContext,
  body: { question: string; topic?: Topic; spread_type?: SpreadType },
): Promise<CreatedReading> {
  const res = await request.post(READINGS_API, {
    data: { question: body.question, topic: body.topic ?? "general", spread_type: body.spread_type ?? "one_card" },
  });
  expect(res.status(), "POST /api/v1/readings").toBe(201);
  return (await res.json()) as CreatedReading;
}

/** Đếm request khớp điều kiện mà trang gửi đi (kể cả request bị huỷ). */
export function countRequests(page: Page, match: (method: string, path: string) => boolean): () => number {
  let count = 0;
  page.on("request", (req) => {
    if (match(req.method(), new URL(req.url()).pathname)) count += 1;
  });
  return () => count;
}

export const isCreateReading = (method: string, path: string) => method === "POST" && path === READINGS_API;
export const isInterpret = (method: string, path: string) => method === "POST" && /\/api\/v1\/readings\/[^/]+\/interpret$/.test(path);
