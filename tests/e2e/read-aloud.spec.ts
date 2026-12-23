// Implements: FR-UI-016 — "Nghe luận giải" trên trình duyệt thật với speechSynthesis giả (cài trước khi trang chạy):
// máy có giọng vi-VN cục bộ ⇒ bấm Nghe phát lần lượt từng phần bằng đúng giọng đó, Tạm dừng/Tiếp tục, Dừng huỷ giọng
// đang đọc; máy chỉ có giọng vi online ⇒ nút bị vô hiệu kèm lý do và không có lời gọi speak() nào (review fix R5:
// không để trình duyệt tự chọn giọng online gửi luận giải lên máy chủ của hãng).
import type { Page } from "@playwright/test";
import { createReadingViaApi, expect, test, uniqueQuestion } from "./helpers";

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

async function openInterpretedResult(page: Page): Promise<void> {
  const reading = await createReadingViaApi(page.request, {
    question: uniqueQuestion("Tuần này mình nên chú tâm vào điều gì?"),
    topic: "general",
    spread_type: "three_cards",
  });
  await page.goto(`/reading/result/${reading.id}`);
  await expect(page.getByTestId("result-overview")).toBeVisible({ timeout: 20_000 });
}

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
