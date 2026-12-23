// Implements: FR-UI-016, FR-UI-017 — "Nghe luận giải" trên trình duyệt thật với speechSynthesis giả (cài trước khi trang
// chạy): máy có giọng vi-VN cục bộ ⇒ bấm Nghe phát lần lượt từng phần bằng đúng giọng đó, Tạm dừng/Tiếp tục, Dừng huỷ giọng
// đang đọc; máy chỉ có giọng vi online ⇒ nút bị vô hiệu kèm lý do và không có lời gọi speak() nào (review fix R5:
// không để trình duyệt tự chọn giọng online gửi luận giải lên máy chủ của hãng). Trang kết quả thu gọn (FR-UI-017) vẫn đọc
// đủ: cả phần "Đọc thêm" của từng lá và "Xem thêm" đang đóng.
import type { Page } from "@playwright/test";
import { READINGS_API, createReadingViaApi, expect, test, uniqueQuestion } from "./helpers";

type FakeVoice = { name: string; lang: string; localService: boolean };
type SpeechLog = { spoken: { text: string; lang: string; voice: string | null }[]; cancels: number };

/** Thay speechSynthesis bằng bản giả: ghi lại mọi speak()/cancel(), đoạn chỉ kết thúc khi test gọi `__speechEnd()`. */
async function installFakeSpeech(page: Page, voices: FakeVoice[]): Promise<void> {
  await page.addInitScript((list: FakeVoice[]) => {
    type Utterance = { text: string; lang: string; rate: number; voice: FakeVoice | null; onend: (() => void) | null };
    const log: SpeechLog = { spoken: [], cancels: 0 };
    let current: Utterance | null = null;
    class FakeUtterance {
      lang = "";
      rate = 1;
      voice: FakeVoice | null = null;
      onend: (() => void) | null = null;
      onerror: ((e: { error: string }) => void) | null = null;
      constructor(readonly text: string) {}
    }
    const synth = {
      speak(u: Utterance) {
        log.spoken.push({ text: u.text, lang: u.lang, voice: u.voice?.name ?? null });
        current = u;
      },
      cancel() {
        log.cancels += 1;
        current = null;
      },
      getVoices: () => list,
      addEventListener() {},
      removeEventListener() {},
    };
    Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
    Object.defineProperty(window, "SpeechSynthesisUtterance", { value: FakeUtterance, configurable: true });
    Object.assign(window, {
      __speechLog: log,
      __speechEnd: () => {
        const u = current;
        current = null;
        u?.onend?.();
      },
    });
  }, voices);
}

const speechLog = (page: Page) => page.evaluate(() => (window as unknown as { __speechLog: SpeechLog }).__speechLog);
const endChunk = (page: Page) => page.evaluate(() => (window as unknown as { __speechEnd: () => void }).__speechEnd());

async function openInterpretedResult(page: Page): Promise<string> {
  const reading = await createReadingViaApi(page.request, {
    question: uniqueQuestion("Tuần này mình nên chú tâm vào điều gì?"),
    topic: "general",
    spread_type: "three_cards",
  });
  await page.goto(`/reading/result/${reading.id}`);
  await expect(page.getByTestId("result-overview")).toBeVisible({ timeout: 20_000 });
  // "Xem thêm" chỉ có khi luận giải đã sẵn sàng (FR-UI-017) — lúc đó luận giải đã lưu.
  await expect(page.getByTestId("result-more")).toBeAttached({ timeout: 20_000 });
  return reading.id;
}

type StoredInterpretation = {
  summary: string;
  cards_analysis: { interpretation: string }[];
  overall_interpretation: string;
  positive_aspects: string[];
  challenges: string[];
  advice: string;
  reflection_questions: string[];
};

const squash = (text: string) => text.replace(/\s+/g, " ").trim();

test("máy có giọng vi-VN cục bộ: Nghe phát lần lượt bằng đúng giọng đó, Tạm dừng/Tiếp tục, Dừng huỷ", async ({ page }) => {
  await installFakeSpeech(page, [
    { name: "Google tiếng Việt", lang: "vi-VN", localService: false },
    { name: "Linh", lang: "vi-VN", localService: true },
    { name: "Samantha", lang: "en-US", localService: true },
  ]);
  await openInterpretedResult(page);

  const player = page.getByTestId("read-aloud");
  const status = player.getByRole("status");
  await player.getByRole("button", { name: "Nghe luận giải" }).click();
  await expect(status).toHaveText(/^Đang đọc phần 1\/\d+…$/);
  let log = await speechLog(page);
  expect(log.spoken).toHaveLength(1);
  expect(log.spoken[0]).toMatchObject({ lang: "vi-VN", voice: "Linh" });

  await endChunk(page);
  await expect(status).toHaveText(/^Đang đọc phần 2\/\d+…$/);
  log = await speechLog(page);
  expect(log.spoken).toHaveLength(2);
  expect(log.spoken.every((s) => s.voice === "Linh")).toBe(true);

  await player.getByRole("button", { name: "Tạm dừng" }).click();
  await expect(status).toHaveText(/^Đã tạm dừng ở phần 2\/\d+\.$/);
  expect((await speechLog(page)).cancels).toBeGreaterThanOrEqual(1);
  await player.getByRole("button", { name: "Tiếp tục" }).click();
  await expect(status).toHaveText(/^Đang đọc phần 2\/\d+…$/);
  // Tiếp tục đọc lại đoạn dở từ đầu.
  log = await speechLog(page);
  expect(log.spoken).toHaveLength(3);
  expect(log.spoken[2].text).toBe(log.spoken[1].text);

  const cancelsBefore = log.cancels;
  await player.getByRole("button", { name: "Dừng", exact: true }).click();
  await expect(status).toHaveText("Đã dừng đọc.");
  expect((await speechLog(page)).cancels).toBe(cancelsBefore + 1);
  await expect(player.getByRole("button", { name: "Nghe luận giải" })).toBeFocused();
});

test("máy chỉ có giọng vi online: nút Nghe bị vô hiệu kèm lý do, không có speak() nào", async ({ page }) => {
  await installFakeSpeech(page, [
    { name: "Microsoft HoaiMy Online (Natural)", lang: "vi-VN", localService: false },
    { name: "Microsoft David", lang: "en-US", localService: true },
  ]);
  await openInterpretedResult(page);

  const player = page.getByTestId("read-aloud");
  const listen = player.getByRole("button", { name: "Nghe luận giải" });
  await expect(listen).toBeDisabled();
  await expect(player).toContainText("Máy bạn chưa có giọng đọc tiếng Việt cài sẵn nên chưa nghe được luận giải.");
  await listen.click({ force: true });
  expect((await speechLog(page)).spoken).toEqual([]);
});

test("trang thu gọn vẫn đọc đủ: cả phần 'Đọc thêm' của từng lá và 'Xem thêm' đang đóng (FR-UI-017)", async ({ page }) => {
  await installFakeSpeech(page, [{ name: "Linh", lang: "vi-VN", localService: true }]);
  const readingId = await openInterpretedResult(page);
  const res = await page.request.get(`${READINGS_API}/${readingId}`);
  expect(res.status()).toBe(200);
  const stored = ((await res.json()) as { interpretation: StoredInterpretation }).interpretation;

  // Các vùng thu gọn đang đóng trong suốt lúc đọc.
  const more = page.getByTestId("result-more");
  await expect(more).not.toHaveAttribute("open");
  await expect(page.getByTestId("card-analysis-more")).toHaveCount(3);

  const player = page.getByTestId("read-aloud");
  const status = player.getByRole("status");
  await player.getByRole("button", { name: "Nghe luận giải" }).click();
  for (let i = 0; i < 200 && (await status.textContent()) !== "Đã đọc xong phần luận giải."; i += 1) {
    const before = (await speechLog(page)).spoken.length;
    await endChunk(page);
    await expect
      .poll(async () => (await speechLog(page)).spoken.length > before || (await status.textContent()) === "Đã đọc xong phần luận giải.")
      .toBe(true);
  }
  await expect(status).toHaveText("Đã đọc xong phần luận giải.");

  const spoken = squash((await speechLog(page)).spoken.map((s) => s.text).join(" "));
  const expected = [
    "Thông điệp chính",
    stored.summary,
    ...stored.cards_analysis.map((card) => card.interpretation),
    "Câu chuyện của trải bài",
    stored.overall_interpretation,
    ...stored.positive_aspects,
    ...stored.challenges,
    stored.advice,
    ...stored.reflection_questions,
  ];
  for (const text of expected) expect(spoken).toContain(squash(text));
  await expect(more).not.toHaveAttribute("open");
  for (const toggle of await page.getByTestId("card-analysis-more").all()) await expect(toggle).not.toHaveAttribute("open");
});
