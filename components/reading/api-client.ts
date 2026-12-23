// Implements: FR-UI-005, FR-UI-011, FR-DRAW-003, FR-DRAW-004, FR-DRAW-008, FR-UI-007, FR-UI-008, FR-UI-010,
// FR-HIST-007, FR-HIST-008, FR-HIST-009, FR-SEC-005, FR-USER-007, FR-READ-021, FR-UI-012, FR-READ-020 — client gọi API
// reading từ trình duyệt. R1: chỉ gửi {question, topic, spread_type} và `context` khi có; lá bài luôn lấy từ response
// của server. Mọi response được parse có kiểu; 201 sai hình dạng ⇒ INVALID_RESPONSE (fail closed, không hiển thị lá đoán
// mò — R7).
// Lỗi được trả thành union có kiểu, hàm không bao giờ ném. Không log nội dung câu hỏi/kết quả (R5).
import { isTopic, type Topic } from "@/components/reading/draft";
import type { FeedbackRating } from "@/components/reading/feedback-client";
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

/** `context`: bối cảnh tuỳ chọn (FR-READ-020); rỗng/chỉ khoảng trắng/`null` ⇒ không gửi. */
export type CreateReadingBody = { question: string; topic: Topic; spread_type: SpreadType; context?: string | null };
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
 * Tạo reading: server validate → safety (câu hỏi và bối cảnh) → rate limit → rút bài → persist rồi trả lá (FR-DRAW-004).
 * Body chỉ gồm ba trường cộng `context` (đã trim) khi người dùng có nhập, dựng tường minh để trường lá bài lọt vào input
 * không bao giờ được gửi (R1).
 */
export async function createReading(
  body: CreateReadingBody,
  options: ApiClientOptions = {},
): Promise<CreateReadingResult> {
  const context = typeof body.context === "string" ? body.context.trim() : "";
  const payload = {
    question: body.question,
    topic: body.topic,
    spread_type: body.spread_type,
    ...(context ? { context } : {}),
  };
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
      // Body rỗng (vd. 204) vẫn đi qua parser: chỉ parser của endpoint 204 chấp nhận `undefined`.
      const data = parseOk(json);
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
  // 429 giữ mã của server khi có (vd. AI_QUOTA_EXCEEDED khác RATE_LIMITED); không có envelope ⇒ RATE_LIMITED.
  const code = serverCode ?? (response.status === 429 ? "RATE_LIMITED" : "HTTP_ERROR");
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

// --- Trang kết quả (FR-UI-007, FR-UI-008, FR-HIST-008): đọc reading và gọi luận giải. ---

/**
 * Server chọn số attempt × `OPENAI_TIMEOUT_MS_READING` (mặc định 2 × 55 s) + backoff sao cho vừa `maxDuration`
 * 120 s của route interpret (FR-READ-021) — client chờ lâu hơn hẳn mốc đó để không bỏ dở một lời gọi sắp thành
 * công. Hết giờ ⇒ TIMEOUT, người dùng "Thử lại" (server trả 202 nếu vẫn đang chạy).
 */
export const INTERPRET_TIMEOUT_MS = 125_000;

export const READING_STATUSES = ["pending", "interpreting", "completed", "failed", "blocked_safety"] as const;
export type ReadingStatus = (typeof READING_STATUSES)[number];

export type CardAnalysis = { card_name: string; position: string; orientation: Orientation; interpretation: string };

/**
 * Output luận giải đã lưu (khớp `InterpretationSchema` v3 ở server). Mọi trường chỉ được render dạng text (R11).
 * Reading v2 đã lưu có thêm `disclaimer` do AI sinh: parser bỏ qua — UI chỉ hiển thị câu tham khảo cố định (FR-READ-021).
 */
export type Interpretation = {
  summary: string;
  cards_analysis: CardAnalysis[];
  overall_interpretation: string;
  positive_aspects: string[];
  challenges: string[];
  advice: string;
  reflection_questions: string[];
};

/** ReadingDto phẳng của `GET /api/v1/readings/{id}` (và `POST /readings/daily`). */
export type ReadingDetail = Omit<CreatedReading, "status"> & {
  status: ReadingStatus;
  /** Bối cảnh người dùng nhập khi tạo reading (FR-READ-020); `null` khi không có. Chỉ render dạng text. */
  context: string | null;
  /** Khác `null` khi và chỉ khi `status = "completed"`. */
  interpretation: Interpretation | null;
  /** Đánh giá 👍/👎 hiện tại của owner (FR-ANA-003); `null` khi chưa đánh giá. */
  feedback: FeedbackRating | null;
};

export type InterpretOutcome = { kind: "completed"; interpretation: Interpretation } | { kind: "interpreting" };

export function readingPath(id: string): string {
  return `${READINGS_ENDPOINT}/${encodeURIComponent(id)}`;
}

/** Reading của chính user (server lọc theo session; reading của người khác là 404 — R9). */
export async function getReading(id: string, options: ApiClientOptions = {}): Promise<ApiResult<ReadingDetail>> {
  return apiRequest(readingPath(id), { method: "GET" }, parseReadingDetail, options);
}

/**
 * Yêu cầu luận giải. Chỉ gửi `idempotency_key` — lá bài luôn là lá server đã rút (R1).
 * 200 ⇒ interpretation (mới hoặc đã lưu); 202 ⇒ đang luận giải ở request khác, caller poll `getReading`.
 */
export async function interpretReading(
  id: string,
  idempotencyKey: string,
  options: ApiClientOptions = {},
): Promise<ApiResult<InterpretOutcome>> {
  return apiRequest(
    `${readingPath(id)}/interpret`,
    { method: "POST", body: { idempotency_key: idempotencyKey } },
    (json) => parseInterpretOutcome(json, id),
    { timeoutMs: INTERPRET_TIMEOUT_MS, ...options },
  );
}

/**
 * `null` khi body không đúng hình dạng (fail closed — không hiển thị nội dung dở dang, R7). Đọc được cả v3 lẫn v2
 * đã lưu; trường `disclaimer` của v2 không được giữ lại.
 */
export function parseInterpretation(json: unknown): Interpretation | null {
  if (!isRecord(json)) return null;
  const { summary, overall_interpretation, advice } = json;
  if (!isNonEmptyString(summary) || !isNonEmptyString(overall_interpretation) || !isNonEmptyString(advice)) return null;
  const positive = stringArray(json.positive_aspects);
  const challenges = stringArray(json.challenges);
  const reflection = stringArray(json.reflection_questions);
  if (!positive || !challenges || !reflection || !Array.isArray(json.cards_analysis)) return null;
  const analyses = json.cards_analysis.map(parseCardAnalysis);
  if (!analyses.every((a): a is CardAnalysis => a !== null)) return null;
  return {
    summary,
    cards_analysis: analyses,
    overall_interpretation,
    positive_aspects: positive,
    challenges,
    advice,
    reflection_questions: reflection,
  };
}

export function parseReadingDetail(json: unknown): ReadingDetail | null {
  const base = parseCreatedReading(json);
  if (!base || !isRecord(json)) return null;
  const status = READING_STATUSES.find((s) => s === json.status);
  if (!status) return null;
  const context = isNonEmptyString(json.context) ? json.context : null;
  const feedback = json.feedback === "up" || json.feedback === "down" ? json.feedback : null;
  if (status !== "completed") return { ...base, status, context, feedback, interpretation: null };
  const interpretation = parseInterpretation(json.interpretation);
  return interpretation ? { ...base, status, context, feedback, interpretation } : null;
}

function parseInterpretOutcome(json: unknown, id: string): InterpretOutcome | null {
  if (!isRecord(json)) return null;
  if (json.reading_id !== undefined && json.reading_id !== id) return null;
  if (json.status === "interpreting") return { kind: "interpreting" };
  if (json.status !== "completed") return null;
  const interpretation = parseInterpretation(json.interpretation);
  return interpretation ? { kind: "completed", interpretation } : null;
}

// --- Lịch sử (FR-HIST-007, FR-HIST-009) và xoá toàn bộ dữ liệu (FR-SEC-005). ---

export const HISTORY_PAGE_SIZE = 20;
export type ListOrder = "desc" | "asc";
export type HistoryQuery = { topic: Topic | null; order: ListOrder; cursor: string | null };

export type ReadingListCard = Pick<
  ReadingCard,
  "card_id" | "slug" | "name_en" | "name_vi" | "position" | "position_label" | "orientation" | "thumb" | "display_order"
>;
/** Mục lịch sử: không có ý nghĩa lá, không có interpretation, không có bối cảnh; `question` đã bị server cắt ≤ 120 ký tự. */
export type ReadingListItem = Omit<ReadingDetail, "cards" | "interpretation" | "failure_count" | "context" | "feedback"> & { cards: ReadingListCard[] };
export type ReadingListPage = { readings: ReadingListItem[]; next_cursor: string | null };

/** Query của `GET /api/v1/readings`: chỉ giới hạn, thứ tự, chủ đề, cursor — không bao giờ có câu hỏi (R5). */
export function historyQueryString({ topic, order, cursor }: HistoryQuery): string {
  const query = new URLSearchParams({ limit: String(HISTORY_PAGE_SIZE), order });
  if (topic) query.set("topic", topic);
  if (cursor) query.set("cursor", cursor);
  return query.toString();
}

/** Lịch sử của trình duyệt hiện tại (server lọc theo session; không có session ⇒ trang rỗng). */
export async function listReadings(query: HistoryQuery, options: ApiClientOptions = {}): Promise<ApiResult<ReadingListPage>> {
  return apiRequest(`${READINGS_ENDPOINT}?${historyQueryString(query)}`, { method: "GET" }, parseReadingListPage, options);
}

/** Xoá cứng một reading (204). 404 ⇒ đã không còn — UI bỏ khỏi danh sách. */
export async function deleteReading(id: string, options: ApiClientOptions = {}): Promise<ApiResult<true>> {
  return apiRequest(readingPath(id), { method: "DELETE" }, acceptNoContent, options);
}

export const USERS_ME_ENDPOINT = "/api/v1/users/me";

/** Xoá cứng toàn bộ dữ liệu của trình duyệt này; server xoá luôn cookie session (204). */
export async function deleteMyData(options: ApiClientOptions = {}): Promise<ApiResult<true>> {
  return apiRequest(USERS_ME_ENDPOINT, { method: "DELETE" }, acceptNoContent, options);
}

// --- Cài đặt người dùng (FR-USER-007, FR-UI-006). ---

export const PREFERENCES_ENDPOINT = `${USERS_ME_ENDPOINT}/preferences`;

/** `users.preferences` như server trả về; key vắng mặt = chưa đặt. */
export type UserPreferences = { reduceMotion?: boolean; defaultSpread?: SpreadType };
export type ReduceMotionPatch = { reduceMotion: boolean };

/**
 * Lưu preference "giảm chuyển động" ở server. Body dựng tường minh từ một trường — server từ chối key lạ (400).
 * Chưa có session ⇒ 401 `UNAUTHORIZED` (lỗi có kiểu, không ném): preference vẫn có hiệu lực ở trình duyệt này.
 */
export async function updatePreferences(
  patch: ReduceMotionPatch,
  options: ApiClientOptions = {},
): Promise<ApiResult<UserPreferences>> {
  const payload = { reduceMotion: patch.reduceMotion === true };
  return apiRequest(PREFERENCES_ENDPOINT, { method: "PATCH", body: payload }, parsePreferences, options);
}

/** `{ preferences }` của PATCH /users/me/preferences; sai kiểu ⇒ `null` (INVALID_RESPONSE). */
export function parsePreferences(json: unknown): UserPreferences | null {
  if (!isRecord(json) || !isRecord(json.preferences)) return null;
  const { reduceMotion, defaultSpread } = json.preferences;
  const out: UserPreferences = {};
  if (reduceMotion !== undefined) {
    if (typeof reduceMotion !== "boolean") return null;
    out.reduceMotion = reduceMotion;
  }
  if (defaultSpread !== undefined) {
    if (typeof defaultSpread !== "string" || !isSpreadType(defaultSpread)) return null;
    out.defaultSpread = defaultSpread;
  }
  return out;
}

export function parseReadingListPage(json: unknown): ReadingListPage | null {
  if (!isRecord(json) || !Array.isArray(json.readings)) return null;
  const cursor = json.next_cursor;
  if (cursor !== null && cursor !== undefined && typeof cursor !== "string") return null;
  const readings = json.readings.map(parseReadingListItem);
  if (!readings.every((r): r is ReadingListItem => r !== null)) return null;
  return { readings, next_cursor: typeof cursor === "string" && cursor.length > 0 ? cursor : null };
}

function parseReadingListItem(raw: unknown): ReadingListItem | null {
  if (!isRecord(raw)) return null;
  const { id, spread_type } = raw;
  if (typeof id !== "string" || !READING_ID.test(id)) return null;
  if (typeof spread_type !== "string" || !isSpreadType(spread_type)) return null;
  const status = READING_STATUSES.find((s) => s === raw.status);
  if (!status || !Array.isArray(raw.cards)) return null;
  const cards = raw.cards.map(parseReadingListCard);
  if (!cards.every((c): c is ReadingListCard => c !== null)) return null;
  return {
    id,
    status,
    topic: isTopic(raw.topic) ? raw.topic : null,
    spread_type,
    question: typeof raw.question === "string" ? raw.question : "",
    is_daily: raw.is_daily === true,
    created_at: typeof raw.created_at === "string" ? raw.created_at : "",
    cards: [...cards].sort((a, b) => a.display_order - b.display_order),
  };
}

function parseReadingListCard(raw: unknown): ReadingListCard | null {
  if (!isRecord(raw)) return null;
  const { card_id, slug, name_en, name_vi, position, orientation, thumb, display_order } = raw;
  if (!isNonEmptyString(card_id) || !isNonEmptyString(slug) || !isNonEmptyString(name_en) || !isNonEmptyString(position)) {
    return null;
  }
  if (orientation !== "upright" && orientation !== "reversed") return null;
  if (typeof thumb !== "string" || !CARD_IMAGE_PATH.test(thumb)) return null;
  if (typeof display_order !== "number" || !Number.isInteger(display_order) || display_order < 0) return null;
  return {
    card_id,
    slug,
    name_en,
    name_vi: isNonEmptyString(name_vi) ? name_vi : name_en,
    position,
    position_label: isNonEmptyString(raw.position_label) ? raw.position_label : "",
    orientation,
    thumb,
    display_order,
  };
}

// --- Lá bài hôm nay (FR-DRAW-008). ---

export const DAILY_ENDPOINT = `${READINGS_ENDPOINT}/daily`;

/**
 * Rút (hoặc lấy lại) lá bài hôm nay. Không gửi tham số nào: câu hỏi, chủ đề, spread và ngày (giờ VN) do server cố
 * định (R1). 201 = vừa rút, 200 = reading đã có trong ngày — cùng hình dạng ReadingDto phẳng.
 */
export async function createDailyReading(options: ApiClientOptions = {}): Promise<ApiResult<ReadingDetail>> {
  return apiRequest(
    DAILY_ENDPOINT,
    { method: "POST", body: {} },
    (json) => {
      const reading = parseReadingDetail(json);
      return reading && reading.is_daily ? reading : null;
    },
    options,
  );
}

// --- Hỏi tiếp (FR-UI-010, FR-HIST-008). ---

/** Như interpret: server có thể thử provider tới 3 lần. Hết giờ ⇒ "Gửi lại" cùng khoá (server trả kết quả đã lưu). */
export const FOLLOW_UP_TIMEOUT_MS = 100_000;

export type ChatMessage = { id: string; role: "user" | "assistant"; content: string; created_at: string };
export type FollowUpOutcome = { kind: "answered"; message: ChatMessage } | { kind: "processing" };
export type FollowUpBody = { question: string; idempotency_key: string };

/** Hội thoại của reading, cũ trước. Hai message đầu là câu hỏi gốc + tóm tắt luận giải. */
export async function getMessages(id: string, options: ApiClientOptions = {}): Promise<ApiResult<ChatMessage[]>> {
  return apiRequest(`${readingPath(id)}/messages`, { method: "GET" }, parseMessages, options);
}

/**
 * Gửi câu hỏi tiếp. Body dựng tường minh từ hai trường; cùng `idempotency_key` gửi lại ⇒ server trả câu trả lời đã lưu
 * (FR-READ-015). 200 ⇒ câu trả lời; 202 ⇒ request trước cùng khoá đang xử lý, caller gửi lại sau ít giây.
 */
export async function askFollowUp(
  id: string,
  body: FollowUpBody,
  options: ApiClientOptions = {},
): Promise<ApiResult<FollowUpOutcome>> {
  const payload = { question: body.question, idempotency_key: body.idempotency_key };
  return apiRequest(`${readingPath(id)}/follow-up`, { method: "POST", body: payload }, parseFollowUpOutcome, {
    timeoutMs: FOLLOW_UP_TIMEOUT_MS,
    ...options,
  });
}

export function parseMessages(json: unknown): ChatMessage[] | null {
  if (!isRecord(json) || !Array.isArray(json.messages)) return null;
  const messages = json.messages.map(parseChatMessage);
  return messages.every((m): m is ChatMessage => m !== null) ? messages : null;
}

function parseChatMessage(raw: unknown): ChatMessage | null {
  if (!isRecord(raw)) return null;
  const { id, role, content, created_at } = raw;
  if (!isNonEmptyString(id) || (role !== "user" && role !== "assistant") || typeof content !== "string") return null;
  return { id, role, content, created_at: typeof created_at === "string" ? created_at : "" };
}

function parseFollowUpOutcome(json: unknown): FollowUpOutcome | null {
  if (!isRecord(json)) return null;
  if (json.status === "processing") return { kind: "processing" };
  const message = parseChatMessage(json.message);
  return message && message.role === "assistant" && message.content.trim() !== "" ? { kind: "answered", message } : null;
}

/** 204 No Content: body rỗng là đúng hình dạng. */
function acceptNoContent(json: unknown): true | null {
  return json === undefined ? true : null;
}

function parseCardAnalysis(raw: unknown): CardAnalysis | null {
  if (!isRecord(raw)) return null;
  const { card_name, position, orientation, interpretation } = raw;
  if (!isNonEmptyString(card_name) || typeof position !== "string" || !isNonEmptyString(interpretation)) return null;
  if (orientation !== "upright" && orientation !== "reversed") return null;
  return { card_name, position, orientation, interpretation };
}
