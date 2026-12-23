// Implements: FR-READ-018, FR-READ-010
// FakeProvider cho test, e2e và dev không có key (AI_PROVIDER=fake). Không gọi mạng, không log.
//   - auto: sinh JSON hợp lệ tất định từ request — đọc các thẻ <card name_en position orientation> trong
//     khối dữ liệu để cards_analysis khớp đúng tập lá đã rút. Thẻ đã escape (‹card›) không được tính.
//   - scripted: hàng đợi kết quả/lỗi, đếm lời gọi, giữ request cuối để test assert.
import type { AiCallKind } from "@/lib/config";
import type { AIProvider, ProviderRequest, ProviderResult, ProviderUsage } from "@/modules/ai/provider";

export const FAKE_MODEL = "fake-tarot-model";

export type FakeMethod = "interpret" | "followUp";

export type FakeStep =
  | { text: string; usage?: ProviderUsage; delayMs?: number }
  | { error: Error; delayMs?: number }
  | { auto: true; delayMs?: number };

export type FakeProviderOptions = { modelFor?: (kind: AiCallKind) => string };

export type ParsedCardTag = { name_en: string; position: string; orientation: string; position_label?: string };

const CARD_TAG = /<card\b([^>]*)>/g;
const ATTR = /([a-z_]+)="([^"]*)"/g;

/** Đọc thẻ <card ...> thật (chưa escape) từ input của prompt. */
export function parseCardTags(input: string): ParsedCardTag[] {
  const cards: ParsedCardTag[] = [];
  for (const tag of input.matchAll(CARD_TAG)) {
    const attrs: Record<string, string> = {};
    for (const [, key, value] of tag[1].matchAll(ATTR)) attrs[key] = value;
    if (attrs.name_en && attrs.position && attrs.orientation) {
      cards.push({
        name_en: attrs.name_en,
        position: attrs.position,
        orientation: attrs.orientation,
        position_label: attrs.position_label,
      });
    }
  }
  return cards;
}

const DISCLAIMER = "Kết quả tarot chỉ mang tính tham khảo, không thay thế tư vấn y tế, pháp lý hay tài chính.";

function autoInterpretation(input: string): string {
  const cards = parseCardTags(input);
  return JSON.stringify({
    summary: "Đây là bản luận giải mẫu do FakeProvider sinh ra để kiểm thử.",
    cards_analysis: cards.map((c) => ({
      card_name: c.name_en,
      position: c.position,
      orientation: c.orientation,
      interpretation: `Lá ${c.name_en} (${c.orientation === "reversed" ? "ngược" : "xuôi"}) ở vị trí ${
        c.position_label ?? c.position
      } gợi ý một góc nhìn để bạn suy ngẫm.`,
    })),
    overall_interpretation: "Các lá bài gợi ý bạn nhìn lại tình huống một cách bình tĩnh và cân bằng.",
    positive_aspects: ["Bạn có khả năng tự nhìn nhận và điều chỉnh."],
    challenges: ["Cần kiên nhẫn với bản thân trong giai đoạn này."],
    advice: "Hãy dành thời gian lắng nghe cảm xúc của mình trước khi quyết định.",
    reflection_questions: ["Điều gì thực sự quan trọng với bạn lúc này?"],
    disclaimer: DISCLAIMER,
  });
}

function autoFollowUp(input: string): string {
  const names = parseCardTags(input).map((c) => c.name_en);
  const basis = names.length > 0 ? `Dựa trên các lá đã rút (${names.join(", ")}), ` : "";
  return JSON.stringify({ answer: `${basis}đây là câu trả lời mẫu do FakeProvider sinh ra để kiểm thử.` });
}

const estimate = (chars: number) => Math.ceil(chars / 3);
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class FakeProvider implements AIProvider {
  readonly name = "fake" as const;
  calls = 0;
  lastRequest?: ProviderRequest;
  readonly requests: { method: FakeMethod; request: ProviderRequest }[] = [];
  private readonly queue: FakeStep[];
  private readonly resolveModel: (kind: AiCallKind) => string;

  private constructor(
    private readonly mode: "auto" | "scripted",
    steps: FakeStep[],
    options: FakeProviderOptions,
  ) {
    this.queue = [...steps];
    this.resolveModel = options.modelFor ?? (() => FAKE_MODEL);
  }

  static auto(options: FakeProviderOptions = {}): FakeProvider {
    return new FakeProvider("auto", [], options);
  }

  static scripted(steps: FakeStep[], options: FakeProviderOptions = {}): FakeProvider {
    return new FakeProvider("scripted", steps, options);
  }

  push(...steps: FakeStep[]): void {
    this.queue.push(...steps);
  }

  modelFor(kind: AiCallKind): string {
    return this.resolveModel(kind);
  }

  interpret(req: ProviderRequest): Promise<ProviderResult> {
    return this.call("interpret", req);
  }

  followUp(req: ProviderRequest): Promise<ProviderResult> {
    return this.call("followUp", req);
  }

  private async call(method: FakeMethod, req: ProviderRequest): Promise<ProviderResult> {
    this.calls += 1;
    this.lastRequest = req;
    this.requests.push({ method, request: req });
    const model = this.modelFor(method === "interpret" ? "interpretation" : "follow_up");

    const step: FakeStep | undefined = this.mode === "auto" ? { auto: true } : this.queue.shift();
    if (!step) throw new Error(`FakeProvider: script exhausted at call ${this.calls}`);
    if (step.delayMs) await sleep(step.delayMs);
    if ("error" in step) throw step.error;

    const text =
      "text" in step ? step.text : method === "interpret" ? autoInterpretation(req.input) : autoFollowUp(req.input);
    const usage =
      "text" in step && step.usage
        ? step.usage
        : { input: estimate(req.instructions.length + req.input.length), output: estimate(text.length), cached: 0 };
    return { text, model, usage, latencyMs: step.delayMs ?? 0 };
  }
}
