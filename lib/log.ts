// Implements: FR-SEC-006, NFR-OPS-002
// Logger JSON một dòng. Chỉ field trong allowlist được ghi — không có cách nào log câu hỏi,
// nội dung luận giải, token hay cookie qua module này (R5, R10).
type Scalar = string | number | boolean | null | undefined;

const ALLOWED_FIELDS = [
  "requestId",
  "readingId",
  "userId",
  "aiRequestId",
  "status",
  "errorCode",
  "errorName",
  "latencyMs",
  "attempt",
  "length",
  "count",
  "route",
  "method",
  "result",
  "requestType",
  "promptVersion",
  "model",
  "provider",
  "inputTokens",
  "outputTokens",
  "range",
  "ipPrefix",
] as const;

export type LogFields = Partial<Record<(typeof ALLOWED_FIELDS)[number], Scalar>>;
type Level = "info" | "warn" | "error";
const allowed = new Set<string>(ALLOWED_FIELDS);

function write(level: Level, event: string, fields: LogFields = {}): void {
  const entry: Record<string, Scalar> = { ts: new Date().toISOString(), level, event };
  for (const [key, value] of Object.entries(fields)) {
    if (allowed.has(key) && (value === null || ["string", "number", "boolean"].includes(typeof value))) {
      entry[key] = value;
    }
  }
  const line = JSON.stringify(entry);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const log = {
  info: (event: string, fields?: LogFields) => write("info", event, fields),
  warn: (event: string, fields?: LogFields) => write("warn", event, fields),
  error: (event: string, fields?: LogFields) => write("error", event, fields),
};
