/** Pure display helpers for the leave module (safe to import from client components). */
import { fmtDate, ymd } from "@/lib/dates";

/** "1 day", "0.5 day", "3 days" */
export function fmtDays(n: number): string {
  const v = Math.round(n * 100) / 100;
  return `${v} ${Math.abs(v) === 1 || Math.abs(v) === 0.5 ? "day" : "days"}`;
}

/** "05 Mar 2026" or "05 Mar – 09 Mar 2026" */
export function fmtRange(start: Date, end: Date): string {
  if (ymd(start) === ymd(end)) return fmtDate(start);
  const sameYear = start.getUTCFullYear() === end.getUTCFullYear();
  return `${fmtDate(start, sameYear ? { day: "2-digit", month: "short" } : undefined)} – ${fmtDate(end)}`;
}

/** Shape returned by the live "how many days is this?" preview. */
export interface LeavePreview {
  days: number | null;
  isPaid: boolean;
  /** Balance left before this request (null for unpaid types or when not known yet) */
  available: number | null;
  /** Days already waiting for approval for the same type and leave year */
  pending: number;
  error: string | null;
}
