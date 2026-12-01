import { requireSession } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { DAY_LABEL } from "@/lib/calendar";
import { parseDate, timeInTz, today, ymd } from "@/lib/dates";
import { csvResponse, toCsv } from "@/lib/format";
import { DAY_CODES, loadDaily } from "@/lib/attendance/queries";
import { SOURCE_LABEL } from "@/lib/attendance/ui";

/** CSV of the daily log (admin). Query: date, dept, branch, status. */
export async function GET(req: Request) {
  const s = await requireSession();
  if (!isAdmin(s)) return new Response("Forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const tz = s.company.timezone;
  const t = today(tz);
  let date = parseDate(sp.get("date")) ?? t;
  if (date > t) date = t;
  const status = sp.get("status");
  const rows = await loadDaily(s.companyId, date, {
    departmentId: sp.get("dept") || undefined, branchId: sp.get("branch") || undefined,
    status: status === "NONE" ? "-" : DAY_CODES.find((c) => c === status),
  });
  const csv = toCsv(
    ["Date", "Employee code", "Employee", "Department", "Branch", "Shift", "Status", "Check in", "Check out", "Late (min)", "Early leave (min)", "Worked (min)", "Overtime (min)", "Overtime approved", "Work mode", "In geofence", "Source", "Leave / holiday", "Note"],
    rows.map((r) => {
      const a = r.day.attendance;
      return [
        ymd(date), r.code, r.name, r.department, r.branch, r.shift, r.day.code === "-" ? "Not marked" : DAY_LABEL[r.day.code],
        timeInTz(a?.checkIn, tz), timeInTz(a?.checkOut, tz), a?.lateMinutes ?? 0, a?.earlyLeaveMinutes ?? 0, a?.workedMinutes ?? 0, a?.overtimeMinutes ?? 0,
        a?.overtimeMinutes ? (a.overtimeApproved ? "Yes" : "No") : "", a?.checkIn ? a.workMode : "", a?.inGeofence == null ? "" : a.inGeofence ? "Yes" : "No",
        a ? SOURCE_LABEL[a.source] ?? a.source : "", r.day.leave?.typeName ?? r.day.holiday ?? "", a?.note ?? "",
      ];
    }),
  );
  return csvResponse(`attendance-${ymd(date)}.csv`, csv);
}
