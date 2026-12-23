// Implements: FR-DRAW-008
// Ngày lịch theo giờ Việt Nam cho daily reading. Hàm thuần, không phụ thuộc múi giờ của server.

export const VN_TIME_ZONE = "Asia/Ho_Chi_Minh";

const vnDayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: VN_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Ngày `YYYY-MM-DD` tại Asia/Ho_Chi_Minh của thời điểm `now` (23:30 UTC → đã là ngày hôm sau). */
export function vnDate(now: Date): string {
  const parts = Object.fromEntries(vnDayFormat.formatToParts(now).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** `YYYY-MM-DD` → Date UTC nửa đêm, đúng giá trị cho cột `@db.Date`. */
export function toDbDate(day: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new RangeError("date must be YYYY-MM-DD");
  return new Date(`${day}T00:00:00.000Z`);
}
