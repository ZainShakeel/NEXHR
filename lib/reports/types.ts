import type { Prisma } from "@prisma/client";
import type { Session } from "@/lib/session";

export type Cell = string | number | null | undefined;
/** How a column is displayed on screen (CSV always gets the raw value). */
export type Fmt = "text" | "num" | "dec" | "money" | "pct";
export interface Column { key: string; label: string; fmt?: Fmt }
/** A row is a plain record keyed by column key. `_href` (optional) links the first cell. */
export type Row = Record<string, Cell>;
export interface ReportTable {
  key: string;
  title: string;
  description?: string;
  columns: Column[];
  rows: Row[];
  totals?: Row;
  empty?: string;
}
export interface ChartSeries { key: string; label: string; color?: string }
export interface ChartSpec {
  type: "bar" | "stacked" | "line" | "donut";
  title: string;
  description?: string;
  data: Record<string, string | number>[];
  xKey: string;
  series: ChartSeries[];
}
export interface Stat { label: string; value: string; hint?: string }
export interface ReportResult { stats: Stat[]; charts?: ChartSpec[]; tables: ReportTable[]; note?: string }

export type FilterKind = "range" | "month" | "year" | "monthOfYear" | "fy" | "department" | "branch";

export interface ReportCtx {
  s: Session;
  companyId: string;
  currency: string;
  tz: string;
  today: Date;
  /** null = whole company (admins); otherwise the manager's reporting line */
  scopeIds: string[] | null;
  from: Date;
  to: Date;
  month: number;
  year: number;
  /** Optional month (1-12) inside `year`, null = not chosen */
  monthOfYear: number | null;
  /** Calendar year in which the selected fiscal year starts */
  fy: number;
  fiscalStartMonth: number;
  leaveYearStartMonth: number;
  departmentId: string | null;
  branchId: string | null;
}

export interface ReportDef {
  slug: string;
  title: string;
  description: string;
  group: "People" | "Time" | "Pay" | "Workplace";
  adminOnly?: boolean;
  filters: FilterKind[];
  /** Default for the "range" filter: year-to-date (default) or the full calendar year */
  defaultRange?: "ytd" | "year";
  run: (c: ReportCtx) => Promise<ReportResult>;
}

export const ACTIVE_STATUSES = ["PROBATION", "ACTIVE", "NOTICE_PERIOD"] as const;

/** Employee filter honouring tenant, manager scope and the department / branch filters. */
export function empWhere(c: ReportCtx): Prisma.EmployeeWhereInput {
  return {
    companyId: c.companyId,
    ...(c.scopeIds ? { id: { in: c.scopeIds } } : {}),
    ...(c.departmentId ? { departmentId: c.departmentId } : {}),
    ...(c.branchId ? { branchId: c.branchId } : {}),
  };
}

export const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);
export const avg = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
export const sum = <T>(list: T[], f: (x: T) => number) => list.reduce((a, x) => a + (f(x) || 0), 0);

/** Counts items per group; rows are sorted by count unless `order` (fixed band order) is given. */
export function groupCount<T>(items: T[], keyOf: (x: T) => string | null | undefined, order?: string[]): Row[] {
  const m = new Map<string, number>();
  for (const i of items) { const k = keyOf(i) || "Not set"; m.set(k, (m.get(k) ?? 0) + 1); }
  const keys = order ? [...order.filter((k) => m.has(k)), ...[...m.keys()].filter((k) => !order.includes(k))] : [...m.keys()].sort((a, b) => m.get(b)! - m.get(a)! || a.localeCompare(b));
  return keys.map((k) => ({ group: k, count: m.get(k)!, share: pct(m.get(k)!, items.length) }));
}
export const groupColumns = (label: string): Column[] => [{ key: "group", label }, { key: "count", label: "Employees", fmt: "num" }, { key: "share", label: "Share", fmt: "pct" }];
