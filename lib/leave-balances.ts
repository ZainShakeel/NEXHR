import { db } from "./db";
import { round2 } from "./format";

/** Leave year a date belongs to (leave years start in settings.leaveYearStartMonth; labelled by starting calendar year). */
export function leaveYearOf(d: Date, startMonth = 1): number {
  return d.getUTCMonth() + 1 >= startMonth ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
}

/**
 * Makes sure the employee has a LeaveBalance row for every active leave type in `year`.
 * YEARLY types get the full quota (pro-rated by remaining months for people who joined during the year);
 * MONTHLY types start at 0 and are topped up by the monthly accrual automation job.
 * Safe to call repeatedly — existing rows are left untouched.
 */
export async function ensureLeaveBalances(companyId: string, employeeId: string, year: number) {
  const [types, emp, settings, existing] = await Promise.all([
    db.leaveType.findMany({ where: { companyId, isActive: true } }),
    db.employee.findUnique({ where: { id: employeeId }, select: { joinDate: true, gender: true } }),
    db.companySettings.findUnique({ where: { companyId }, select: { leaveYearStartMonth: true } }),
    db.leaveBalance.findMany({ where: { employeeId, year }, select: { leaveTypeId: true } }),
  ]);
  if (!emp) return;
  const startMonth = settings?.leaveYearStartMonth ?? 1;
  const have = new Set(existing.map((b) => b.leaveTypeId));
  const yearStart = new Date(Date.UTC(year, startMonth - 1, 1));
  for (const t of types) {
    if (have.has(t.id)) continue;
    if (t.applicableGender !== "ALL" && emp.gender && t.applicableGender !== emp.gender.toUpperCase()) continue;
    let allocated = 0;
    if (t.accrual === "YEARLY") {
      allocated = t.daysPerYear;
      if (emp.joinDate > yearStart) {
        const monthsIn = (emp.joinDate.getUTCFullYear() - yearStart.getUTCFullYear()) * 12 + emp.joinDate.getUTCMonth() - yearStart.getUTCMonth();
        allocated = Math.round(((t.daysPerYear * Math.max(0, 12 - monthsIn)) / 12) * 2) / 2;
      }
    }
    await db.leaveBalance.create({ data: { employeeId, leaveTypeId: t.id, year, allocated: round2(allocated) } }).catch(() => {});
  }
}
export const availableOf = (b: { allocated: number; carried: number; adjusted: number; used: number }) => round2(b.allocated + b.carried + b.adjusted - b.used);
