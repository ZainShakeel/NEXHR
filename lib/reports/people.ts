import { db } from "@/lib/db";
import { addDays, addMonths, dateOnly, diffDays, fmtDate } from "@/lib/dates";
import { fullName, humanize, num } from "@/lib/format";
import { ACTIVE_STATUSES, avg, empWhere, groupColumns, groupCount, pct, type ReportCtx, type ReportResult, type Row } from "./types";

const AGE_BANDS = ["Under 25", "25 - 34", "35 - 44", "45 - 54", "55 and above", "Not recorded"];
const TENURE_BANDS = ["Under 6 months", "6 - 12 months", "1 - 2 years", "2 - 5 years", "5 - 10 years", "10+ years"];

const yearsBetween = (a: Date, b: Date) => diffDays(a, b) / 365.25;
export function ageBand(dob: Date | null, now: Date) {
  if (!dob) return "Not recorded";
  const a = yearsBetween(now, dob);
  return a < 25 ? AGE_BANDS[0] : a < 35 ? AGE_BANDS[1] : a < 45 ? AGE_BANDS[2] : a < 55 ? AGE_BANDS[3] : AGE_BANDS[4];
}
export function tenureBand(join: Date, now: Date) {
  const y = yearsBetween(now, join);
  return y < 0.5 ? TENURE_BANDS[0] : y < 1 ? TENURE_BANDS[1] : y < 2 ? TENURE_BANDS[2] : y < 5 ? TENURE_BANDS[3] : y < 10 ? TENURE_BANDS[4] : TENURE_BANDS[5];
}
export function tenureText(join: Date, end: Date) {
  const months = Math.max(0, Math.floor(diffDays(end, join) / 30.44));
  return months < 12 ? `${months} mo` : `${Math.floor(months / 12)}y ${months % 12}m`;
}

export async function headcountReport(c: ReportCtx): Promise<ReportResult> {
  const emps = await db.employee.findMany({
    where: { ...empWhere(c), status: { in: [...ACTIVE_STATUSES] } },
    select: {
      employmentType: true, gender: true, dateOfBirth: true, joinDate: true, status: true,
      department: { select: { name: true } }, branch: { select: { name: true } }, designation: { select: { title: true } },
    },
  });
  const ages = emps.filter((e) => e.dateOfBirth).map((e) => yearsBetween(c.today, e.dateOfBirth!));
  const tenures = emps.map((e) => Math.max(0, yearsBetween(c.today, e.joinDate)));
  const byDept = groupCount(emps, (e) => e.department?.name ?? "No department");
  const byGender = groupCount(emps, (e) => (e.gender ? humanize(e.gender) : "Not recorded"));
  const table = (key: string, title: string, label: string, rows: Row[]) => ({ key, title, columns: groupColumns(label), rows, totals: rows.length ? { group: "Total", count: emps.length, share: 100 } : undefined, empty: "No active employees match these filters." });
  return {
    stats: [
      { label: "Active headcount", value: num(emps.length), hint: `${emps.filter((e) => e.status === "PROBATION").length} on probation` },
      { label: "Departments", value: num(byDept.filter((r) => r.group !== "No department").length) },
      { label: "Average age", value: ages.length ? `${num(avg(ages), 1)} yrs` : "—", hint: ages.length < emps.length ? `${emps.length - ages.length} without date of birth` : undefined },
      { label: "Average tenure", value: emps.length ? `${num(avg(tenures), 1)} yrs` : "—" },
    ],
    charts: [
      { type: "bar", title: "Headcount by department", data: byDept.map((r) => ({ name: String(r.group), count: Number(r.count) })), xKey: "name", series: [{ key: "count", label: "Employees" }] },
      { type: "donut", title: "Gender split", data: byGender.map((r) => ({ name: String(r.group), count: Number(r.count) })), xKey: "name", series: [{ key: "count", label: "Employees" }] },
    ],
    tables: [
      table("department", "By department", "Department", byDept),
      table("branch", "By branch", "Branch", groupCount(emps, (e) => e.branch?.name ?? "No branch")),
      table("designation", "By designation", "Designation", groupCount(emps, (e) => e.designation?.title ?? "No designation")),
      table("type", "By employment type", "Employment type", groupCount(emps, (e) => humanize(e.employmentType))),
      table("gender", "By gender", "Gender", byGender),
      table("age", "By age band", "Age band", groupCount(emps, (e) => ageBand(e.dateOfBirth, c.today), AGE_BANDS)),
      table("tenure", "By tenure", "Tenure", groupCount(emps, (e) => tenureBand(e.joinDate, c.today), TENURE_BANDS)),
    ],
  };
}

export async function turnoverReport(c: ReportCtx): Promise<ReportResult> {
  const emps = await db.employee.findMany({
    where: { ...empWhere(c), joinDate: { lte: c.to } },
    select: {
      id: true, code: true, firstName: true, lastName: true, joinDate: true, exitDate: true, status: true, employmentType: true,
      department: { select: { name: true } }, designation: { select: { title: true } },
    },
    orderBy: { joinDate: "desc" },
  });
  const hires = emps.filter((e) => e.joinDate >= c.from);
  const exits = emps.filter((e) => e.exitDate && e.exitDate >= c.from && e.exitDate <= c.to).sort((a, b) => b.exitDate!.getTime() - a.exitDate!.getTime());
  const opening = emps.filter((e) => e.joinDate < c.from && (!e.exitDate || e.exitDate >= c.from)).length;
  const closing = emps.filter((e) => !e.exitDate || e.exitDate > c.to).length;
  const average = (opening + closing) / 2;

  // Month buckets (at most 24 so the chart stays readable)
  const buckets: { name: string; start: Date; end: Date }[] = [];
  let cur = dateOnly(c.from.getUTCFullYear(), c.from.getUTCMonth() + 1, 1);
  while (cur <= c.to && buckets.length < 24) {
    const next = addMonths(cur, 1);
    buckets.push({ name: fmtDate(cur, { month: "short", year: "2-digit" }), start: cur, end: addDays(next, -1) });
    cur = next;
  }
  const base = (e: (typeof emps)[number]) => ({ _href: `/people/${e.id}`, employee: fullName(e), code: e.code, department: e.department?.name ?? "—", designation: e.designation?.title ?? "—" });
  return {
    stats: [
      { label: "Hires", value: num(hires.length) },
      { label: "Exits", value: num(exits.length) },
      { label: "Attrition rate", value: `${num(pct(exits.length, average), 1)}%`, hint: "Exits / average headcount" },
      { label: "Headcount", value: `${num(opening)} → ${num(closing)}`, hint: `Net change ${closing - opening >= 0 ? "+" : ""}${closing - opening}` },
    ],
    charts: [{
      type: "bar", title: "Hires and exits by month",
      data: buckets.map((b) => ({ name: b.name, hires: hires.filter((e) => e.joinDate >= b.start && e.joinDate <= b.end).length, exits: exits.filter((e) => e.exitDate! >= b.start && e.exitDate! <= b.end).length })),
      xKey: "name", series: [{ key: "hires", label: "Hires" }, { key: "exits", label: "Exits", color: "#f59e0b" }],
    }],
    tables: [
      {
        key: "joiners", title: "Joiners", empty: "Nobody joined in this period.",
        columns: [{ key: "employee", label: "Employee" }, { key: "code", label: "Code" }, { key: "department", label: "Department" }, { key: "designation", label: "Designation" }, { key: "type", label: "Type" }, { key: "joined", label: "Joined" }],
        rows: hires.map((e) => ({ ...base(e), type: humanize(e.employmentType), joined: fmtDate(e.joinDate) })),
      },
      {
        key: "leavers", title: "Leavers", empty: "Nobody left in this period.",
        columns: [{ key: "employee", label: "Employee" }, { key: "code", label: "Code" }, { key: "department", label: "Department" }, { key: "designation", label: "Designation" }, { key: "reason", label: "Exit type" }, { key: "joined", label: "Joined" }, { key: "exit", label: "Last day" }, { key: "tenure", label: "Tenure" }],
        rows: exits.map((e) => ({ ...base(e), reason: humanize(e.status), joined: fmtDate(e.joinDate), exit: fmtDate(e.exitDate), tenure: tenureText(e.joinDate, e.exitDate!) })),
      },
    ],
  };
}
