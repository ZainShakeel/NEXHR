/**
 * Date conventions
 *  - "Date-only" values (@db.Date columns: joinDate, attendance.date, leave start/end …) are JS Dates at
 *    UTC midnight of the calendar day. Build them ONLY with the helpers here (today, parseDate, dateOnly)
 *    and read them with ymd()/fmtDate() — never with local getters.
 *  - Instants (checkIn, createdAt …) are normal timestamps; show them with fmtTime/fmtDateTime in the company tz.
 */
export const DEFAULT_TZ = "Asia/Karachi";
const DAY = 86_400_000;

function tzParts(d: Date, tz: string) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  const p: Record<string, number> = {};
  for (const x of f.formatToParts(d)) if (x.type !== "literal") p[x.type] = Number(x.value);
  return p as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

export const dateOnly = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
/** Today's calendar date in the company timezone (as a date-only value). */
export function today(tz = DEFAULT_TZ): Date {
  const p = tzParts(new Date(), tz);
  return dateOnly(p.year, p.month, p.day);
}
/** "YYYY-MM-DD" (from an <input type=date>) -> date-only. Returns null for empty/invalid input. */
export function parseDate(s: unknown): Date | null {
  if (typeof s !== "string") return null;
  const m = s.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const d = dateOnly(+m[1], +m[2], +m[3]);
  return isNaN(d.getTime()) ? null : d;
}
/** date-only -> "YYYY-MM-DD" (also the value for <input type=date>). */
export const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
export const addMonths = (d: Date, n: number) => {
  const r = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const last = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(d.getUTCDate(), last));
  return r;
};
export const diffDays = (a: Date, b: Date) => Math.round((a.getTime() - b.getTime()) / DAY);
export const dow = (d: Date) => d.getUTCDay();
export const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
/** First and last date-only of a month (month is 1-12). */
export const monthRange = (year: number, month: number) => ({
  start: dateOnly(year, month, 1),
  end: dateOnly(year, month, daysInMonth(year, month)),
});
export function eachDay(start: Date, end: Date): Date[] {
  const out: Date[] = [];
  for (let t = start.getTime(); t <= end.getTime(); t += DAY) out.push(new Date(t));
  return out;
}
export const sameDay = (a: Date, b: Date) => ymd(a) === ymd(b);

/** The instant at which the wall clock in `tz` shows `time` ("HH:mm") on the given date-only day. */
export function zonedTime(day: Date, time: string, tz = DEFAULT_TZ): Date {
  const [h, m] = time.split(":").map(Number);
  const guess = new Date(day.getTime() + (h * 60 + (m || 0)) * 60_000);
  const p = tzParts(guess, tz);
  const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return new Date(guess.getTime() - (shown - guess.getTime()));
}
/** "YYYY-MM-DDTHH:mm" from <input type=datetime-local> interpreted in tz -> instant. */
export function parseDateTimeLocal(s: unknown, tz = DEFAULT_TZ): Date | null {
  if (typeof s !== "string") return null;
  const m = s.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  if (!m) return null;
  const d = parseDate(m[1]);
  return d ? zonedTime(d, m[2], tz) : null;
}
/** Instant -> "HH:mm" wall-clock in tz (value for <input type=time>). */
export function timeInTz(d: Date | null | undefined, tz = DEFAULT_TZ): string {
  if (!d) return "";
  const p = tzParts(d, tz);
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}
/** Instant -> the date-only calendar day it falls on in tz. */
export function dayOf(d: Date, tz = DEFAULT_TZ): Date {
  const p = tzParts(d, tz);
  return dateOnly(p.year, p.month, p.day);
}

// ── Display ──
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthName = (m: number) => MONTHS[m - 1] ?? "";
/** Format a date-only value: "05 Mar 2026". */
export function fmtDate(d: Date | null | undefined, opts?: Intl.DateTimeFormatOptions): string {
  if (!d) return "—";
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...(opts ?? { day: "2-digit", month: "short", year: "numeric" }) }).format(d);
}
/** Format an instant's time in tz: "09:05 AM". */
export function fmtTime(d: Date | null | undefined, tz = DEFAULT_TZ): string {
  if (!d) return "—";
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(d);
}
/** Format an instant in tz: "05 Mar 2026, 09:05 AM". */
export function fmtDateTime(d: Date | null | undefined, tz = DEFAULT_TZ): string {
  if (!d) return "—";
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }).format(d);
}
export function fmtMinutes(min: number | null | undefined): string {
  if (!min) return "0h";
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}
export function timeAgo(d: Date): string {
  const s = Math.max(0, (Date.now() - d.getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return fmtDate(dayOf(d));
}
/** Fiscal year label for a payroll month, e.g. (2026, 9, startMonth 7) -> "2026-27". */
export function fiscalYearOf(year: number, month: number, startMonth = 7): string {
  const fy = month >= startMonth ? year : year - 1;
  return startMonth === 1 ? String(fy) : `${fy}-${String((fy + 1) % 100).padStart(2, "0")}`;
}
