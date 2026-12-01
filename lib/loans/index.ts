import type { Prisma } from "@prisma/client";
import { MONTHS, today } from "@/lib/dates";
import { round2 } from "@/lib/format";

export const LOAN_TYPES = ["LOAN", "ADVANCE"] as const;
export const LOAN_STATUSES = ["PENDING", "ACTIVE", "CLOSED", "REJECTED", "CANCELLED"] as const;
export const MAX_INSTALLMENTS = 60;
/** Employee statuses that are still on the payroll. */
export const ON_PAYROLL = ["PROBATION", "ACTIVE", "NOTICE_PERIOD"] as const;

export type YearMonth = { year: number; month: number };
export type MonthOption = { value: string; label: string };

/** (2026, 3) -> "2026-03" — the value used by the start-month <select>. */
export const ym = (year: number, month: number) => `${year}-${String(month).padStart(2, "0")}`;
export function parseYm(v: string | null | undefined): YearMonth | null {
  const m = (v ?? "").match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  const year = +m[1], month = +m[2];
  return month >= 1 && month <= 12 ? { year, month } : null;
}
export const ymLabel = (year: number, month: number) => `${(MONTHS[month - 1] ?? "").slice(0, 3)} ${year}`;
/** Sortable index of a month. */
export const ymIndex = (year: number, month: number) => year * 12 + (month - 1);
export const fromIndex = (i: number): YearMonth => ({ year: Math.floor(i / 12), month: (i % 12) + 1 });
export function currentYm(tz: string): YearMonth {
  const t = today(tz);
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1 };
}
/** `count` months starting at `from` (plus `include`, when it falls outside the range). */
export function monthOptions(from: YearMonth, count = 13, include?: YearMonth | null): MonthOption[] {
  const start = ymIndex(from.year, from.month);
  const idx = Array.from({ length: Math.abs(count) }, (_, i) => (count < 0 ? start - i : start + i));
  if (include && !idx.includes(ymIndex(include.year, include.month))) idx.push(ymIndex(include.year, include.month));
  if (count > 0) idx.sort((a, b) => a - b); else idx.sort((a, b) => b - a);
  return idx.map((i) => { const p = fromIndex(i); return { value: ym(p.year, p.month), label: `${MONTHS[p.month - 1]} ${p.year}` }; });
}

export type ScheduleRow = YearMonth & { amount: number };
/**
 * Projected payroll deductions for the remaining balance. Mirrors the payroll rule:
 * each month from the start month, min(installmentAmount, balance) until the balance reaches zero.
 */
export function upcomingSchedule(
  loan: { status: string; amount: number; balance: number; installmentAmount: number; startYear: number; startMonth: number },
  repayments: { month: number; year: number; method: string }[],
  now: YearMonth,
): ScheduleRow[] {
  if (loan.status !== "ACTIVE" && loan.status !== "PENDING") return [];
  let remaining = loan.status === "PENDING" ? loan.amount : loan.balance;
  if (!(loan.installmentAmount > 0)) return [];
  let idx = Math.max(ymIndex(loan.startYear, loan.startMonth), ymIndex(now.year, now.month));
  const lastPayroll = Math.max(-1, ...repayments.filter((r) => r.method === "PAYROLL").map((r) => ymIndex(r.year, r.month)));
  if (lastPayroll >= idx) idx = lastPayroll + 1;
  const out: ScheduleRow[] = [];
  while (remaining > 0.004 && out.length < 120) {
    const amount = round2(Math.min(loan.installmentAmount, remaining));
    out.push({ ...fromIndex(idx), amount });
    remaining = round2(remaining - amount);
    idx++;
  }
  return out;
}

/** Percentage of the principal already repaid. */
export function repaidPercent(loan: { status: string; amount: number; balance: number }) {
  if (loan.status === "CLOSED") return 100;
  if (loan.status !== "ACTIVE" || !(loan.amount > 0)) return 0;
  return Math.max(0, Math.min(100, Math.round(((loan.amount - loan.balance) / loan.amount) * 100)));
}

/** Prisma filter matching employees by name / code (every word must match). */
export function employeeSearch(q: string | null | undefined): Prisma.EmployeeWhereInput | undefined {
  const words = (q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 5);
  if (!words.length) return undefined;
  return {
    AND: words.map((w) => ({
      OR: [
        { firstName: { contains: w, mode: "insensitive" as const } },
        { lastName: { contains: w, mode: "insensitive" as const } },
        { code: { contains: w, mode: "insensitive" as const } },
      ],
    })),
  };
}

/** Filter for the admin "All loans" list and its CSV export. */
export function loanFilter(companyId: string, sp: Record<string, string | undefined>): Prisma.LoanWhereInput {
  const status = (LOAN_STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as (typeof LOAN_STATUSES)[number]) : undefined;
  const type = (LOAN_TYPES as readonly string[]).includes(sp.type ?? "") ? sp.type : undefined;
  return { companyId, status, type, employee: employeeSearch(sp.q) };
}
