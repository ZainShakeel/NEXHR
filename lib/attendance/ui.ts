/** Presentation helpers shared by the attendance pages (no database access — safe to import anywhere). */
import type { DayCode } from "@/lib/calendar";
import { monthName, today } from "@/lib/dates";

/** Tailwind classes for a coloured day-code cell. */
export const CODE_CELL: Record<DayCode, string> = {
  P: "bg-emerald-100 text-emerald-800",
  L: "bg-amber-100 text-amber-800",
  HD: "bg-orange-100 text-orange-800",
  A: "bg-red-100 text-red-700",
  LV: "bg-sky-100 text-sky-800",
  UL: "bg-violet-100 text-violet-800",
  H: "bg-fuchsia-100 text-fuchsia-800",
  W: "bg-slate-100 text-slate-500",
  "-": "bg-transparent text-slate-300",
};
/** Softer full-cell backgrounds for the personal month calendar. */
export const CODE_DAY_BG: Record<DayCode, string> = {
  P: "bg-emerald-50 border-emerald-100",
  L: "bg-amber-50 border-amber-100",
  HD: "bg-orange-50 border-orange-100",
  A: "bg-red-50 border-red-100",
  LV: "bg-sky-50 border-sky-100",
  UL: "bg-violet-50 border-violet-100",
  H: "bg-fuchsia-50 border-fuchsia-100",
  W: "bg-slate-50 border-slate-100",
  "-": "bg-white border-line",
};
export const CODE_ORDER: DayCode[] = ["P", "L", "HD", "A", "LV", "UL", "H", "W"];

export const REQUEST_TYPES = [
  { value: "MISSED_PUNCH", label: "Missed punch" },
  { value: "CORRECTION", label: "Time correction" },
  { value: "WORK_FROM_HOME", label: "Work from home" },
] as const;
export const requestTypeLabel = (t: string) => REQUEST_TYPES.find((x) => x.value === t)?.label ?? t;

export const SOURCE_LABEL: Record<string, string> = { WEB: "Web", MANUAL: "Manual", AUTO: "Auto check-out", IMPORT: "Import", REGULARIZED: "Regularised" };

/** Parses a "YYYY-MM" query value; falls back to the current month in the company timezone. */
export function parseMonth(v: string | undefined, tz: string): { year: number; month: number; value: string } {
  const m = v?.match(/^(\d{4})-(\d{2})$/);
  let year: number, month: number;
  if (m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 2000 && +m[1] <= 2100) { year = +m[1]; month = +m[2]; }
  else { const t = today(tz); year = t.getUTCFullYear(); month = t.getUTCMonth() + 1; }
  return { year, month, value: `${year}-${String(month).padStart(2, "0")}` };
}
export function shiftMonth(year: number, month: number, by: number): string {
  const d = new Date(Date.UTC(year, month - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
export const monthLabelOf = (year: number, month: number) => `${monthName(month)} ${year}`;
/** Minutes -> decimal hours with one digit, e.g. 495 -> "8.3". */
export const hours = (min: number) => (Math.round((min / 60) * 10) / 10).toString();
