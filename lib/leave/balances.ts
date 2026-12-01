/**
 * Leave-module balance helpers that sit on top of lib/leave-balances.ts (which is shared and frozen):
 * leave-year maths, carry forward, deterministic monthly accrual.
 */
import type { EmployeeStatus, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { addDays, dateOnly, today } from "@/lib/dates";
import { round2 } from "@/lib/format";
import { availableOf, ensureLeaveBalances, leaveYearOf } from "@/lib/leave-balances";

type Tx = Prisma.TransactionClient;

/** Employees who are still on the payroll and therefore hold leave balances. */
export const ACTIVE_STATUSES: EmployeeStatus[] = ["PROBATION", "ACTIVE", "NOTICE_PERIOD"];

export const roundHalf = (n: number) => Math.round(n * 2) / 2;

/** First and last day of a leave year (labelled by its starting calendar year). */
export function leaveYearRange(year: number, startMonth: number) {
  return { start: dateOnly(year, startMonth, 1), end: addDays(dateOnly(year + 1, startMonth, 1), -1) };
}
/** "2026" for calendar leave years, "2026-27" otherwise. */
export function leaveYearLabel(year: number, startMonth: number) {
  return startMonth === 1 ? String(year) : `${year}-${String((year + 1) % 100).padStart(2, "0")}`;
}

/** Leave-year start month plus the current leave year for a company. */
export async function getLeaveContext(companyId: string, tz?: string) {
  const settings = await db.companySettings.findUnique({ where: { companyId }, select: { leaveYearStartMonth: true, weekendDays: true } });
  const startMonth = settings?.leaveYearStartMonth ?? 1;
  const now = today(tz);
  return { startMonth, weekendDays: settings?.weekendDays ?? [0, 6], today: now, year: leaveYearOf(now, startMonth) };
}

/**
 * Days a MONTHLY-accrual type has earned so far in `year`: daysPerYear / 12 for every month from
 * max(year start, joining month) up to and including the month of `asOf`, rounded to 0.5.
 * Purely a function of its inputs, so writing it again never double counts.
 */
export function monthlyAllocation(daysPerYear: number, joinDate: Date, year: number, startMonth: number, asOf: Date): number {
  const { start, end } = leaveYearRange(year, startMonth);
  const from = joinDate > start ? dateOnly(joinDate.getUTCFullYear(), joinDate.getUTCMonth() + 1, 1) : start;
  const upTo = asOf > end ? end : asOf;
  if (upTo < from) return 0;
  const months = (upTo.getUTCFullYear() - from.getUTCFullYear()) * 12 + upTo.getUTCMonth() - from.getUTCMonth() + 1;
  return roundHalf((daysPerYear / 12) * Math.max(0, Math.min(12, months)));
}

type BalanceNumbers = { allocated: number; carried: number; adjusted: number; used: number };
/** Days carried into the next year: what is left, capped by the type's maximum, never negative. */
export function carryAmount(prev: BalanceNumbers | null | undefined, type: { carryForward: boolean; maxCarryForward: number }): number {
  if (!prev || !type.carryForward) return 0;
  return round2(Math.max(0, Math.min(availableOf(prev), type.maxCarryForward)));
}

/**
 * ensureLeaveBalances + the two things it leaves to the leave module for the rows it has just created:
 * carry forward from the previous year and the accrued-so-far allocation of MONTHLY types.
 * Existing rows are never touched. Returns the number of rows created.
 * The caller must already have checked that the employee belongs to the company.
 */
export async function ensureBalancesWithCarry(companyId: string, employeeId: string, year: number, tz?: string): Promise<number> {
  const before = await db.leaveBalance.findMany({ where: { employeeId, year }, select: { leaveTypeId: true } });
  await ensureLeaveBalances(companyId, employeeId, year);
  const had = new Set(before.map((b) => b.leaveTypeId));
  const created = (await db.leaveBalance.findMany({ where: { employeeId, year }, include: { leaveType: true } })).filter((b) => !had.has(b.leaveTypeId));
  if (created.length === 0) return 0;

  const special = created.filter((b) => b.leaveType.carryForward || b.leaveType.accrual === "MONTHLY");
  if (special.length) {
    const [emp, settings, prev] = await Promise.all([
      db.employee.findUnique({ where: { id: employeeId }, select: { joinDate: true } }),
      db.companySettings.findUnique({ where: { companyId }, select: { leaveYearStartMonth: true } }),
      db.leaveBalance.findMany({ where: { employeeId, year: year - 1, leaveTypeId: { in: special.map((b) => b.leaveTypeId) } } }),
    ]);
    const startMonth = settings?.leaveYearStartMonth ?? 1;
    const now = today(tz);
    for (const b of special) {
      const data: { carried?: number; allocated?: number } = {};
      const carried = carryAmount(prev.find((p) => p.leaveTypeId === b.leaveTypeId), b.leaveType);
      if (carried > 0) data.carried = carried;
      if (b.leaveType.accrual === "MONTHLY" && emp) {
        const allocated = monthlyAllocation(b.leaveType.daysPerYear, emp.joinDate, year, startMonth, now);
        if (allocated !== b.allocated) data.allocated = allocated;
      }
      if (Object.keys(data).length) await db.leaveBalance.update({ where: { id: b.id }, data });
    }
  }
  return created.length;
}

/**
 * After `year`'s balance changed (approval, cancellation, adjustment): if next year's row already exists
 * (someone applied in advance), keep its carried-forward figure in line with what is really left.
 */
export async function syncCarry(tx: Tx, employeeId: string, leaveTypeId: string, year: number) {
  const type = await tx.leaveType.findUnique({ where: { id: leaveTypeId }, select: { carryForward: true, maxCarryForward: true } });
  if (!type?.carryForward) return;
  const rows = await tx.leaveBalance.findMany({ where: { employeeId, leaveTypeId, year: { in: [year, year + 1] } } });
  const cur = rows.find((r) => r.year === year);
  const next = rows.find((r) => r.year === year + 1);
  if (!cur || !next) return;
  const carried = carryAmount(cur, type);
  if (carried !== next.carried) await tx.leaveBalance.update({ where: { id: next.id }, data: { carried } });
}

/** Days waiting for approval per leave type for one employee within a leave year. */
export async function pendingByType(employeeId: string, year: number, startMonth: number, excludeRequestId?: string): Promise<Map<string, number>> {
  const rows = await db.leaveRequest.findMany({
    where: { employeeId, status: "PENDING", ...(excludeRequestId ? { id: { not: excludeRequestId } } : {}) },
    select: { leaveTypeId: true, days: true, startDate: true },
  });
  const out = new Map<string, number>();
  for (const r of rows) {
    if (leaveYearOf(r.startDate, startMonth) !== year) continue;
    out.set(r.leaveTypeId, round2((out.get(r.leaveTypeId) ?? 0) + r.days));
  }
  return out;
}
