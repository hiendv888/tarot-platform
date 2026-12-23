// Implements: FR-UI-005, FR-UI-011, FR-DRAW-003, FR-DRAW-004 — client gọi API reading từ trình duyệt.
// R1: chỉ gửi {question, topic, spread_type}; lá bài luôn lấy từ response của server. Mọi response được parse
// có kiểu; 201 sai hình dạng ⇒ INVALID_RESPONSE (fail closed, không hiển thị lá đoán mò — R7).
// Lỗi được trả thành union có kiểu, hàm không bao giờ ném. Không log nội dung câu hỏi/kết quả (R5).
import { isTopic, type Topic } from "@/components/reading/draft";
import { SPREAD_CONFIG, isSpreadType, type SpreadType } from "@/modules/reading/spread-config";
import { SUPPORT_RESOURCES } from "@/modules/ai/support-resources";

export const READINGS_ENDPOINT = "/api/v1/readings";
/** Timeout tường minh cho mọi lời gọi API từ trình duyệt. */
export const DEFAULT_API_TIMEOUT_MS = 15_000;

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;
export type ApiClientOptions = {
  /** Inject để test; mặc định `globalThis.fetch`. */
  fetch?: FetchLike;
  timeoutMs?: number;
};

/** Mã lỗi từ envelope `{ error: { code } }` của server, cộng các mã phía client. */
export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "CRISIS_DETECTED"
  | "RATE_LIMITED"
  | "DECK_UNAVAILABLE"
  | "NETWORK_ERROR"
  | "TIMEOUT"
  | "INVALID_RESPONSE"
  | "HTTP_ERROR"
  | (string & {});

export type ApiFailure = {
  ok: false;
  code: ApiErrorCode;
  /** `error.message` của server (text, có thể rỗng). UI tự chọn câu hiển thị theo `code`. */
  message: string;
  /** HTTP status; 0 khi không có response (mạng, timeout). */
  status: number;
  /** `error.details` nguyên văn — đọc qua hàm parse có kiểu, vd. `crisisResourcesFrom`. */
  details: unknown;
  /** Giây chờ theo header `Retry-After` (429), `null` nếu không có. */
  retryAfterSec: number | null;
};

export type ApiResult<T> = { ok: true; status: number; data: T } | ApiFailure;

export type Orientation = "upright" | "reversed";

export type ReadingCard = {
  card_id: string;
  slug: string;
  name_en: string;
  name_vi: string;
  position: string;
  position_label: string;
  orientation: Orientation;
  image: string;
  thumb: string;
  display_order: number;
  keywords: string[];
  meaning: string | null;
  keywords_vi: string[] | null;
  meaning_vi: string | null;
};

export type CreatedReading = {
  id: string;
  status: string;
  topic: Topic | null;
  spread_type: SpreadType;
  question: string;
  is_daily: boolean;
  created_at: string;
  cards: ReadingCard[];
  failure_count: number;
};

export type CreateReadingBody = { question: string; topic: Topic; spread_type: SpreadType };
export type CreateReadingResult = { ok: true; reading: CreatedReading } | ApiFailure;

/** Kênh hỗ trợ hiển thị trên màn hình khủng hoảng (FR-UI-011). Chỉ `tel:`. */
export type SupportLink = {
  label: string;
  number: string;
  href: `tel:${string}`;
  description?: string;
};

const NON_RETRYABLE: ReadonlySet<string> = new Set(["CRISIS_DETECTED", "VALIDATION_ERROR"]);
const MESSAGE_MAX_LENGTH = 300;
/** Ảnh lá chỉ được là đường dẫn nội bộ dưới /tarot/ — không URL ngoài, không `..`, không scheme lạ. */
const CARD_IMAGE_PATH = /^\/tarot\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.(?:webp|png|jpe?g|avif)$/;
/** Id reading đi vào path `/reading/result/{id}` nên phải URL-safe. */
const READING_ID = /^[A-Za-z0-9_-]{1,64}$/;
const PHONE_NUMBER = /^\+?[0-9]{2,15}$/;

/**
 * Tạo reading: server validate → safety → rate limit → rút bài → persist rồi trả lá (FR-DRAW-004).
 * Body chỉ gồm ba trường, dựng tường minh để trường lá bài lọt vào input không bao giờ được gửi (R1).
 */
export async function createReading(
  body: CreateReadingBody,
  options: ApiClientOptions = {},
): Promise<CreateReadingResult> {
  const payload = { question: body.question, topic: body.topic, spread_type: body.spread_type };
  const result = await apiRequest(READINGS_ENDPOINT, { method: "POST", body: payload }, parseCreatedReading, options);
  return result.ok ? { ok: true, reading: result.data } : result;
}

/**
 * Gọi một endpoint JSON same-origin với timeout tường minh và envelope lỗi chung.
 * `parseOk` trả `null` khi body 2xx không đúng hình dạng ⇒ `INVALID_RESPONSE`.
 */
export async function apiRequest<T>(
  path: string,
  request: { method: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown },
  parseOk: (json: unknown) => T | null,
  options: ApiClientOptions = {},
): Promise<ApiResult<T>> {
  const fetchImpl: FetchLike = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_API_TIMEOUT_MS);
  try {
    const response = await fetchImpl(path, {
      method: request.method,
      credentials: "same-origin",
      headers:
        request.body === undefined
          ? { accept: "application/json" }
          : { "content-type": "application/json", accept: "application/json" },
      body: request.body === undefined ? undefined : JSON.stringify(request.body),
      signal: controller.signal,
    });
    const json = parseJson(await response.text());
    if (response.ok) {
      const data = json === undefined ? null : parseOk(json);
      return data === null ? clientFailure("INVALID_RESPONSE", response.status) : { ok: true, status: response.status, data };
    }
    return errorFromResponse(response, json);
  } catch {
    // Không có response: hoặc hết thời gian chờ (đã abort), hoặc lỗi mạng. Cả hai đều cho thử lại.
    return clientFailure(controller.signal.aborted ? "TIMEOUT" : "NETWORK_ERROR", 0);
  } finally {
    clearTimeout(timer);
  }
}

/** `false` cho lỗi mà gửi lại cùng body không bao giờ thành công (khủng hoảng, câu hỏi không hợp lệ). */
export function isRetryable(result: ApiFailure): boolean {
  return !NON_RETRYABLE.has(result.code);
}

/**
 * Kênh hỗ trợ từ `details.resources` của 422 `CRISIS_DETECTED`. Danh sách rỗng hoặc có mục không hợp lệ
 * ⇒ dùng danh sách tích hợp sẵn (115, 113, 111): màn hình hỗ trợ không bao giờ thiếu kênh gọi.
 */
export function crisisResourcesFrom(details: unknown): SupportLink[] {
  const raw = isRecord(details) ? details.resources : undefined;
  if (Array.isArray(raw) && raw.length > 0) {
    const parsed = raw.map(parseSupportLink);
    if (parsed.every((item): item is SupportLink => item !== null)) return parsed;
  }
  return SUPPORT_RESOURCES.map((r) => ({ label: r.label, number: r.number, href: r.href, description: r.description }));
}

/** Header `Retry-After`: số giây hoặc HTTP-date. Giá trị âm/không đọc được ⇒ `null`. */
export function parseRetryAfter(value: string | null, nowMs: number): number | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  const at = Date.parse(trimmed);
  if (Number.isNaN(at) || /^-/.test(trimmed)) return null;
  return Math.max(0, Math.ceil((at - nowMs) / 1000));
}

function errorFromResponse(response: Response, json: unknown): ApiFailure {
  const envelope = isRecord(json) && isRecord(json.error) ? json.error : null;
  const serverCode = typeof envelope?.code === "string" && envelope.code.length > 0 ? envelope.code : null;
  const code = response.status === 429 ? "RATE_LIMITED" : (serverCode ?? "HTTP_ERROR");
  const message = typeof envelope?.message === "string" ? envelope.message.slice(0, MESSAGE_MAX_LENGTH) : "";
  return {
    ok: false,
    code,
    message,
    status: response.status,
    details: envelope?.details ?? null,
    retryAfterSec: parseRetryAfter(response.headers.get("retry-after"), Date.now()),
  };
}

/** Lỗi phát sinh ở client (không có envelope server), vd. response 201 không dùng được. */
export function clientFailure(code: ApiErrorCode, status: number): ApiFailure {
  return { ok: false, code, message: "", status, details: null, retryAfterSec: null };
}

/** `undefined` khi body rỗng hoặc không phải JSON (vd. trang lỗi HTML của proxy). */
function parseJson(text: string): unknown {
  if (text.trim() === "") return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function parseCreatedReading(json: unknown): CreatedReading | null {
  if (!isRecord(json)) return null;
  const { id, spread_type } = json;
  if (typeof id !== "string" || !READING_ID.test(id)) return null;
  if (typeof spread_type !== "string" || !isSpreadType(spread_type)) return null;
  if (!Array.isArray(json.cards)) return null;
  const cards = json.cards.map(parseReadingCard);
  if (!cards.every((c): c is ReadingCard => c !== null)) return null;
  if (cards.length !== SPREAD_CONFIG[spread_type].cardCount || !isPermutationOfOrders(cards)) return null;
  return {
    id,
    status: typeof json.status === "string" ? json.status : "",
    topic: isTopic(json.topic) ? json.topic : null,
    spread_type,
    question: typeof json.question === "string" ? json.question : "",
    is_daily: json.is_daily === true,
    created_at: typeof json.created_at === "string" ? json.created_at : "",
    cards,
    failure_count: typeof json.failure_count === "number" ? json.failure_count : 0,
  };
}

function parseReadingCard(raw: unknown): ReadingCard | null {
  if (!isRecord(raw)) return null;
  const { card_id, slug, name_en, name_vi, position, orientation, image, thumb, display_order } = raw;
  if (!isNonEmptyString(card_id) || !isNonEmptyString(slug) || !isNonEmptyString(name_en)) return null;
  if (!isNonEmptyString(position)) return null;
  if (orientation !== "upright" && orientation !== "reversed") return null;
  if (typeof image !== "string" || !CARD_IMAGE_PATH.test(image)) return null;
  if (typeof display_order !== "number" || !Number.isInteger(display_order) || display_order < 0) return null;
  return {
    card_id,
    slug,
    name_en,
    name_vi: isNonEmptyString(name_vi) ? name_vi : name_en,
    position,
    position_label: isNonEmptyString(raw.position_label) ? raw.position_label : "",
    orientation,
    image,
    thumb: typeof thumb === "string" && CARD_IMAGE_PATH.test(thumb) ? thumb : image,
    display_order,
    keywords: stringArray(raw.keywords) ?? [],
    meaning: typeof raw.meaning === "string" ? raw.meaning : null,
    keywords_vi: stringArray(raw.keywords_vi),
    meaning_vi: typeof raw.meaning_vi === "string" ? raw.meaning_vi : null,
  };
}

/** `display_order` phải đúng là 0..N−1, mỗi giá trị một lần (FR-DRAW-004). */
function isPermutationOfOrders(cards: readonly { display_order: number }[]): boolean {
  const seen = new Set(cards.map((c) => c.display_order));
  return seen.size === cards.length && cards.every((c) => c.display_order < cards.length);
}

function parseSupportLink(raw: unknown): SupportLink | null {
  if (!isRecord(raw)) return null;
  const { label, number, href } = raw;
  if (!isNonEmptyString(label) || label.length > 120) return null;
  if (typeof number !== "string" || !PHONE_NUMBER.test(number)) return null;
  if (href !== `tel:${number}`) return null;
  const known = SUPPORT_RESOURCES.find((r) => r.number === number);
  return { label, number, href: `tel:${number}`, ...(known ? { description: known.description } : {}) };
}

function stringArray(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((v) => typeof v === "string") ? value : null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
