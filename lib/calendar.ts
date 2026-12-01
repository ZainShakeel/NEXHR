/**
 * Shared attendance calendar — the single source of truth for "what happened on day X for employee Y".
 * Used by the attendance sheet, payroll engine, reports and the nightly finalize job, so all agree.
 */
import type { Attendance } from "@prisma/client";
import { db } from "./db";
import { addDays, dow, eachDay, today, ymd } from "./dates";

/** P present · L late · HD half day · A absent · LV paid leave · UL unpaid leave · H holiday · W weekend · "-" not applicable (future / not employed / today without a punch) */
export type DayCode = "P" | "L" | "HD" | "A" | "LV" | "UL" | "H" | "W" | "-";

export interface DayInfo {
  date: Date;
  ymd: string;
  code: DayCode;
  /** Employee was employed on this day (joined, not yet exited) */
  employed: boolean;
  /** A day the employee was expected to work (not weekend/holiday, and employed) */
  isWorkingDay: boolean;
  attendance: Attendance | null;
  holiday: string | null;
  /** Approved leave covering this day: fraction is 1 or 0.5 */
  leave: { typeName: string; color: string; isPaid: boolean; fraction: number } | null;
}

export interface DaySummary {
  days: number;
  /** Days the employee was employed within the range */
  employedDays: number;
  workingDays: number;
  /** Full-day equivalents actually worked (half day = 0.5) */
  present: number;
  lateCount: number;
  halfDays: number;
  absent: number;
  paidLeave: number;
  unpaidLeave: number;
  holidays: number;
  weekends: number;
  workedMinutes: number;
  lateMinutes: number;
  overtimeMinutes: number;
  approvedOvertimeMinutes: number;
}

export const DAY_LABEL: Record<DayCode, string> = {
  P: "Present", L: "Late", HD: "Half day", A: "Absent", LV: "Leave", UL: "Unpaid leave", H: "Holiday", W: "Weekend", "-": "—",
};

/**
 * Resolves each day in [from, to] for the given employees (all active-in-range employees when omitted).
 * Precedence: a punch always wins (even on a weekend) → approved leave → holiday → weekend → absent.
 */
export async function getDayMatrix(companyId: string, opts: { from: Date; to: Date; employeeIds?: string[] }): Promise<Map<string, DayInfo[]>> {
  const { from, to } = opts;
  const [company, settings, employees, holidays] = await Promise.all([
    db.company.findUnique({ where: { id: companyId }, select: { timezone: true } }),
    db.companySettings.findUnique({ where: { companyId } }),
    db.employee.findMany({
      where: { companyId, ...(opts.employeeIds ? { id: { in: opts.employeeIds } } : { joinDate: { lte: to }, OR: [{ exitDate: null }, { exitDate: { gte: from } }] }) },
      select: { id: true, joinDate: true, exitDate: true, branchId: true },
    }),
    db.holiday.findMany({ where: { companyId, date: { gte: from, lte: to } } }),
  ]);
  const ids = employees.map((e) => e.id);
  const [rows, leaves] = await Promise.all([
    db.attendance.findMany({ where: { companyId, employeeId: { in: ids }, date: { gte: from, lte: to } } }),
    db.leaveRequest.findMany({
      where: { companyId, employeeId: { in: ids }, status: "APPROVED", startDate: { lte: to }, endDate: { gte: from } },
      include: { leaveType: { select: { name: true, color: true, isPaid: true } } },
    }),
  ]);
  const weekend = new Set(settings?.weekendDays ?? [0, 6]);
  const now = today(company?.timezone);
  const attByKey = new Map(rows.map((r) => [`${r.employeeId}|${ymd(r.date)}`, r]));
  const range = eachDay(from, to);
  const out = new Map<string, DayInfo[]>();

  for (const e of employees) {
    const myLeaves = leaves.filter((l) => l.employeeId === e.id);
    const list: DayInfo[] = [];
    for (const d of range) {
      const key = ymd(d);
      const employed = d >= e.joinDate && (!e.exitDate || d <= e.exitDate);
      const hol = holidays.find((h) => ymd(h.date) === key && (!h.branchId || h.branchId === e.branchId));
      const isWeekend = weekend.has(dow(d));
      const att = attByKey.get(`${e.id}|${key}`) ?? null;
      const lv = myLeaves.find((l) => l.startDate <= d && l.endDate >= d);
      const isWorkingDay = employed && !hol && !isWeekend;
      const leave = lv && isWorkingDay ? { typeName: lv.leaveType.name, color: lv.leaveType.color, isPaid: lv.leaveType.isPaid, fraction: lv.isHalfDay ? 0.5 : 1 } : null;

      let code: DayCode;
      if (!employed) code = "-";
      else if (att?.checkIn || (att && ["PRESENT", "LATE", "HALF_DAY"].includes(att.status))) {
        code = att.status === "LATE" ? "L" : att.status === "HALF_DAY" ? "HD" : "P";
      } else if (leave && leave.fraction === 1) code = leave.isPaid ? "LV" : "UL";
      else if (hol) code = "H";
      else if (isWeekend) code = "W";
      else if (leave) code = leave.isPaid ? "LV" : "UL"; // half-day leave, other half not worked
      else if (d > now) code = "-";
      else if (d.getTime() === now.getTime() && !att) code = "-";
      else code = "A";

      list.push({ date: d, ymd: key, code, employed, isWorkingDay, attendance: att, holiday: hol?.name ?? null, leave });
    }
    out.set(e.id, list);
  }
  return out;
}

export function summarize(days: DayInfo[]): DaySummary {
  const s: DaySummary = {
    days: days.length, employedDays: 0, workingDays: 0, present: 0, lateCount: 0, halfDays: 0, absent: 0, paidLeave: 0, unpaidLeave: 0,
    holidays: 0, weekends: 0, workedMinutes: 0, lateMinutes: 0, overtimeMinutes: 0, approvedOvertimeMinutes: 0,
  };
  for (const d of days) {
    if (d.isWorkingDay) s.workingDays++;
    if (d.employed) s.employedDays++;
    const lf = d.leave?.fraction ?? 0;
    const addLeave = (f: number) => { if (!d.leave) return; if (d.leave.isPaid) s.paidLeave += f; else s.unpaidLeave += f; };
    switch (d.code) {
      case "P": s.present += 1; if (lf === 0.5 && d.isWorkingDay) { s.present -= 0.5; addLeave(0.5); } break;
      case "L": s.present += 1; s.lateCount++; if (lf === 0.5 && d.isWorkingDay) { s.present -= 0.5; addLeave(0.5); } break;
      case "HD":
        s.present += 0.5; s.halfDays++;
        if (d.isWorkingDay) { if (lf === 0.5) addLeave(0.5); else s.absent += 0.5; }
        break;
      case "LV": case "UL": addLeave(lf || 1); if (lf === 0.5) s.absent += 0.5; break;
      case "A": s.absent += 1; break;
      case "H": s.holidays++; break;
      case "W": s.weekends++; break;
    }
    if (d.attendance) {
      s.workedMinutes += d.attendance.workedMinutes;
      s.lateMinutes += d.attendance.lateMinutes;
      s.overtimeMinutes += d.attendance.overtimeMinutes;
      if (d.attendance.overtimeApproved) s.approvedOvertimeMinutes += d.attendance.overtimeMinutes;
    }
  }
  return s;
}

/** Working days between two dates for one employee (excludes weekends & holidays). Used for leave day counting. */
export async function countWorkingDays(companyId: string, from: Date, to: Date, branchId?: string | null): Promise<number> {
  const [settings, holidays] = await Promise.all([
    db.companySettings.findUnique({ where: { companyId }, select: { weekendDays: true } }),
    db.holiday.findMany({ where: { companyId, date: { gte: from, lte: to } } }),
  ]);
  const weekend = new Set(settings?.weekendDays ?? [0, 6]);
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (weekend.has(dow(d))) continue;
    if (holidays.some((h) => ymd(h.date) === ymd(d) && (!h.branchId || h.branchId === branchId))) continue;
    n++;
  }
  return n;
}
