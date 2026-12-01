import { db } from "@/lib/db";
import { getDayMatrix, summarize, type DayInfo, type DaySummary } from "@/lib/calendar";
import { fmtDate, monthName, monthRange } from "@/lib/dates";
import { availableOf, leaveYearOf } from "@/lib/leave-balances";
import { fullName, num, round2 } from "@/lib/format";
import { ACTIVE_STATUSES, empWhere, pct, sum, type ReportCtx, type ReportResult, type Row } from "./types";

/** Per-day present / late / absent / on-leave head counts from a day matrix (shared with the dashboard). */
export function dailySeries(matrix: Map<string, DayInfo[]>, label: (d: Date) => string = (d) => fmtDate(d, { day: "2-digit", month: "short" })) {
  const first = matrix.values().next().value as DayInfo[] | undefined;
  if (!first) return [];
  const out = first.map((d) => ({ name: label(d.date), ymd: d.ymd, present: 0, late: 0, absent: 0, leave: 0, expected: 0 }));
  for (const days of matrix.values()) {
    days.forEach((d, i) => {
      const o = out[i];
      if (!o) return;
      if (d.isWorkingDay) o.expected++;
      if (d.code === "P" || d.code === "HD") o.present++;
      else if (d.code === "L") o.late++;
      else if (d.code === "A") o.absent++;
      else if (d.code === "LV" || d.code === "UL") o.leave++;
    });
  }
  return out;
}

async function monthData(c: ReportCtx) {
  const { start, end } = monthRange(c.year, c.month);
  const emps = await db.employee.findMany({
    where: { ...empWhere(c), joinDate: { lte: end }, OR: [{ exitDate: null }, { exitDate: { gte: start } }] },
    select: { id: true, code: true, firstName: true, lastName: true, department: { select: { name: true } } },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
  });
  const matrix = emps.length ? await getDayMatrix(c.companyId, { from: start, to: end, employeeIds: emps.map((e) => e.id) }) : new Map<string, DayInfo[]>();
  const rows = emps.map((e) => ({ e, s: summarize(matrix.get(e.id) ?? []) }));
  return { emps, matrix, rows, label: `${monthName(c.month)} ${c.year}` };
}
const who = (e: { id: string; code: string; firstName: string; lastName: string; department: { name: string } | null }): Row => ({ _href: `/people/${e.id}`, employee: fullName(e), code: e.code, department: e.department?.name ?? "—" });
const hours = (min: number) => round2(min / 60);
const accounted = (s: DaySummary) => s.present + s.absent + s.paidLeave + s.unpaidLeave;

export async function attendanceReport(c: ReportCtx): Promise<ReportResult> {
  const { rows, matrix, label } = await monthData(c);
  const tot = (f: (s: DaySummary) => number) => round2(sum(rows, (r) => f(r.s)));
  const present = tot((s) => s.present), acc = tot(accounted);
  return {
    stats: [
      { label: "Employees", value: num(rows.length), hint: label },
      { label: "Attendance rate", value: acc > 0 ? `${num(pct(present, acc), 1)}%` : "—", hint: "Days worked / days due so far" },
      { label: "Late arrivals", value: num(tot((s) => s.lateCount)) },
      { label: "Absent days", value: num(tot((s) => s.absent), 1) },
      { label: "Overtime", value: `${num(hours(tot((s) => s.overtimeMinutes)), 1)} h` },
    ],
    charts: [{
      type: "stacked", title: `Daily attendance — ${label}`,
      data: dailySeries(matrix, (d) => String(d.getUTCDate())).map((d) => ({ name: d.name, present: d.present, late: d.late, absent: d.absent, leave: d.leave })),
      xKey: "name", series: [{ key: "present", label: "Present" }, { key: "late", label: "Late", color: "#f59e0b" }, { key: "absent", label: "Absent", color: "#ef4444" }, { key: "leave", label: "On leave", color: "#38bdf8" }],
    }],
    tables: [{
      key: "summary", title: `Attendance summary — ${label}`, empty: "No employees match these filters for this month.",
      columns: [
        { key: "employee", label: "Employee" }, { key: "code", label: "Code" }, { key: "department", label: "Department" },
        { key: "workingDays", label: "Working days", fmt: "num" }, { key: "present", label: "Present", fmt: "dec" }, { key: "late", label: "Late", fmt: "num" },
        { key: "halfDays", label: "Half days", fmt: "num" }, { key: "absent", label: "Absent", fmt: "dec" }, { key: "paidLeave", label: "Paid leave", fmt: "dec" },
        { key: "unpaidLeave", label: "Unpaid leave", fmt: "dec" }, { key: "worked", label: "Worked hrs", fmt: "dec" }, { key: "overtime", label: "Overtime hrs", fmt: "dec" },
      ],
      rows: rows.map(({ e, s }) => ({ ...who(e), workingDays: s.workingDays, present: s.present, late: s.lateCount, halfDays: s.halfDays, absent: s.absent, paidLeave: s.paidLeave, unpaidLeave: s.unpaidLeave, worked: hours(s.workedMinutes), overtime: hours(s.overtimeMinutes) })),
      totals: rows.length ? {
        employee: "Total", workingDays: tot((s) => s.workingDays), present, late: tot((s) => s.lateCount), halfDays: tot((s) => s.halfDays), absent: tot((s) => s.absent),
        paidLeave: tot((s) => s.paidLeave), unpaidLeave: tot((s) => s.unpaidLeave), worked: hours(tot((s) => s.workedMinutes)), overtime: hours(tot((s) => s.overtimeMinutes)),
      } : undefined,
    }],
  };
}

export async function lateAbsenceReport(c: ReportCtx): Promise<ReportResult> {
  const { rows, label } = await monthData(c);
  const late = rows.filter((r) => r.s.lateCount > 0).sort((a, b) => b.s.lateCount - a.s.lateCount || b.s.lateMinutes - a.s.lateMinutes);
  const absent = rows.filter((r) => r.s.absent + r.s.unpaidLeave > 0).sort((a, b) => b.s.absent - a.s.absent || b.s.unpaidLeave - a.s.unpaidLeave);
  const totalLate = sum(rows, (r) => r.s.lateCount), totalAbsent = round2(sum(rows, (r) => r.s.absent));
  return {
    stats: [
      { label: "Late arrivals", value: num(totalLate), hint: label },
      { label: "Employees late at least once", value: `${num(late.length)} of ${num(rows.length)}` },
      { label: "Absent days", value: num(totalAbsent, 1) },
      { label: "Employees with absences", value: `${num(rows.filter((r) => r.s.absent > 0).length)} of ${num(rows.length)}` },
    ],
    charts: [
      { type: "bar", title: "Most late arrivals", data: late.slice(0, 10).map((r) => ({ name: fullName(r.e), late: r.s.lateCount })), xKey: "name", series: [{ key: "late", label: "Late arrivals", color: "#f59e0b" }] },
      { type: "bar", title: "Most absent days", data: absent.filter((r) => r.s.absent > 0).slice(0, 10).map((r) => ({ name: fullName(r.e), absent: r.s.absent })), xKey: "name", series: [{ key: "absent", label: "Absent days", color: "#ef4444" }] },
    ],
    tables: [
      {
        key: "late", title: `Late arrivals ranking — ${label}`, empty: "No late arrivals recorded this month.",
        columns: [{ key: "rank", label: "#", fmt: "num" }, { key: "employee", label: "Employee" }, { key: "code", label: "Code" }, { key: "department", label: "Department" }, { key: "late", label: "Late arrivals", fmt: "num" }, { key: "minutes", label: "Total late (min)", fmt: "num" }, { key: "average", label: "Avg late (min)", fmt: "num" }, { key: "share", label: "% of days worked", fmt: "pct" }],
        rows: late.map(({ e, s }, i) => ({ rank: i + 1, ...who(e), late: s.lateCount, minutes: s.lateMinutes, average: Math.round(s.lateMinutes / s.lateCount), share: pct(s.lateCount, s.present + s.halfDays * 0.5) })),
      },
      {
        key: "absence", title: `Absenteeism ranking — ${label}`, empty: "No absences recorded this month.",
        columns: [{ key: "rank", label: "#", fmt: "num" }, { key: "employee", label: "Employee" }, { key: "code", label: "Code" }, { key: "department", label: "Department" }, { key: "workingDays", label: "Working days", fmt: "num" }, { key: "absent", label: "Absent", fmt: "dec" }, { key: "unpaidLeave", label: "Unpaid leave", fmt: "dec" }, { key: "rate", label: "Absence rate", fmt: "pct" }],
        rows: absent.map(({ e, s }, i) => ({ rank: i + 1, ...who(e), workingDays: s.workingDays, absent: s.absent, unpaidLeave: s.unpaidLeave, rate: pct(s.absent + s.unpaidLeave, accounted(s)) })),
      },
    ],
  };
}

export async function leaveReport(c: ReportCtx): Promise<ReportResult> {
  const year = leaveYearOf(c.to, c.leaveYearStartMonth);
  const [requests, pending, balances] = await Promise.all([
    db.leaveRequest.findMany({
      where: { companyId: c.companyId, status: "APPROVED", startDate: { lte: c.to }, endDate: { gte: c.from }, employee: empWhere(c) },
      select: { days: true, employeeId: true, leaveType: { select: { id: true, name: true, isPaid: true } }, employee: { select: { id: true, code: true, firstName: true, lastName: true, department: { select: { name: true } } } } },
    }),
    db.leaveRequest.count({ where: { companyId: c.companyId, status: "PENDING", startDate: { lte: c.to }, endDate: { gte: c.from }, employee: empWhere(c) } }),
    db.leaveBalance.findMany({
      where: { year, leaveType: { companyId: c.companyId }, employee: { ...empWhere(c), status: { in: [...ACTIVE_STATUSES] } } },
      select: { allocated: true, carried: true, adjusted: true, used: true, leaveType: { select: { name: true } }, employee: { select: { id: true, code: true, firstName: true, lastName: true, department: { select: { name: true } } } } },
      orderBy: [{ employee: { firstName: "asc" } }, { leaveType: { name: "asc" } }],
    }),
  ]);
  const byType = new Map<string, { name: string; paid: boolean; requests: number; days: number; people: Set<string> }>();
  const byEmp = new Map<string, { row: Row; type: string; requests: number; days: number }>();
  for (const r of requests) {
    const t = byType.get(r.leaveType.id) ?? { name: r.leaveType.name, paid: r.leaveType.isPaid, requests: 0, days: 0, people: new Set<string>() };
    t.requests++; t.days += r.days; t.people.add(r.employeeId); byType.set(r.leaveType.id, t);
    const k = `${r.employeeId}|${r.leaveType.id}`;
    const e = byEmp.get(k) ?? { row: who(r.employee), type: r.leaveType.name, requests: 0, days: 0 };
    e.requests++; e.days += r.days; byEmp.set(k, e);
  }
  const types = [...byType.values()].sort((a, b) => b.days - a.days);
  const totalDays = round2(sum(requests, (r) => r.days));
  const people = new Set(requests.map((r) => r.employeeId)).size;
  return {
    stats: [
      { label: "Approved requests", value: num(requests.length), hint: pending ? `${pending} still pending` : undefined },
      { label: "Days taken", value: num(totalDays, 1) },
      { label: "Employees on leave", value: num(people) },
      { label: "Average per employee", value: people ? `${num(totalDays / people, 1)} days` : "—" },
    ],
    charts: [{ type: "donut", title: "Leave days by type", data: types.map((t) => ({ name: t.name, days: round2(t.days) })), xKey: "name", series: [{ key: "days", label: "Days" }] }],
    tables: [
      {
        key: "types", title: "Leave taken by type", empty: "No approved leave in this period.",
        columns: [{ key: "type", label: "Leave type" }, { key: "paid", label: "Paid" }, { key: "requests", label: "Requests", fmt: "num" }, { key: "days", label: "Days", fmt: "dec" }, { key: "employees", label: "Employees", fmt: "num" }, { key: "share", label: "Share of days", fmt: "pct" }],
        rows: types.map((t) => ({ type: t.name, paid: t.paid ? "Yes" : "No", requests: t.requests, days: round2(t.days), employees: t.people.size, share: pct(t.days, totalDays) })),
        totals: types.length ? { type: "Total", requests: requests.length, days: totalDays, employees: people, share: 100 } : undefined,
      },
      {
        key: "employees", title: "Leave taken by employee", description: "Requests overlapping the period are counted in full.", empty: "No approved leave in this period.",
        columns: [{ key: "employee", label: "Employee" }, { key: "code", label: "Code" }, { key: "department", label: "Department" }, { key: "type", label: "Leave type" }, { key: "requests", label: "Requests", fmt: "num" }, { key: "days", label: "Days", fmt: "dec" }],
        rows: [...byEmp.values()].sort((a, b) => String(a.row.employee).localeCompare(String(b.row.employee)) || b.days - a.days).map((e) => ({ ...e.row, type: e.type, requests: e.requests, days: round2(e.days) })),
      },
      {
        key: "balances", title: `Leave balances — ${year}`, description: "Snapshot of the current balances of active employees for the leave year.", empty: "No leave balances have been created for this year yet.",
        columns: [{ key: "employee", label: "Employee" }, { key: "code", label: "Code" }, { key: "department", label: "Department" }, { key: "type", label: "Leave type" }, { key: "allocated", label: "Allocated", fmt: "dec" }, { key: "carried", label: "Carried", fmt: "dec" }, { key: "adjusted", label: "Adjusted", fmt: "dec" }, { key: "used", label: "Used", fmt: "dec" }, { key: "available", label: "Available", fmt: "dec" }],
        rows: balances.map((b) => ({ ...who(b.employee), type: b.leaveType.name, allocated: b.allocated, carried: b.carried, adjusted: b.adjusted, used: b.used, available: availableOf(b) })),
      },
    ],
  };
}
