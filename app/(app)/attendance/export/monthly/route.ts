import { requireSession } from "@/lib/session";
import { getTeamIds, isAdmin } from "@/lib/permissions";
import { eachDay, monthRange } from "@/lib/dates";
import { csvResponse, toCsv } from "@/lib/format";
import { loadSheet } from "@/lib/attendance/queries";
import { hours, parseMonth } from "@/lib/attendance/ui";

/** CSV of the monthly sheet (admins: company; managers: their team). Query: month=YYYY-MM, dept. */
export async function GET(req: Request) {
  const s = await requireSession();
  const admin = isAdmin(s);
  const teamIds = admin ? undefined : await getTeamIds(s);
  if (!admin && !teamIds?.length) return new Response("Forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const { year, month, value } = parseMonth(sp.get("month") ?? undefined, s.company.timezone);
  const { start, end } = monthRange(year, month);
  const rows = await loadSheet(s.companyId, year, month, { departmentId: sp.get("dept") || undefined, onlyIds: teamIds });
  const days = eachDay(start, end);
  const csv = toCsv(
    ["Employee code", "Employee", "Department", ...days.map((d) => String(d.getUTCDate())), "Present", "Late", "Half days", "Absent", "Paid leave", "Unpaid leave", "Holidays", "Weekends", "Worked hours", "Overtime hours", "Approved overtime hours"],
    rows.map((r) => [
      r.code, r.name, r.department, ...r.days.map((d) => d.code),
      r.summary.present, r.summary.lateCount, r.summary.halfDays, r.summary.absent, r.summary.paidLeave, r.summary.unpaidLeave, r.summary.holidays, r.summary.weekends,
      hours(r.summary.workedMinutes), hours(r.summary.overtimeMinutes), hours(r.summary.approvedOvertimeMinutes),
    ]),
  );
  return csvResponse(`attendance-sheet-${value}.csv`, csv);
}
