import { db } from "@/lib/db";
import { getSession } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { dayOf, ymd } from "@/lib/dates";
import { csvResponse, fullName, humanize, toCsv } from "@/lib/format";
import { requestWhere } from "@/lib/leave/queries";

/** CSV of leave requests matching the "All requests" filters (admin only). */
export async function GET(req: Request) {
  const s = await getSession();
  if (!s) return new Response("Unauthorized", { status: 401 });
  if (!isAdmin(s)) return new Response("Forbidden", { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const rows = await db.leaveRequest.findMany({
    where: requestWhere(s.companyId, sp),
    include: {
      leaveType: { select: { name: true, code: true, isPaid: true } },
      employee: { select: { firstName: true, lastName: true, code: true, department: { select: { name: true } } } },
    },
    orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
    take: 10000,
  });
  const tz = s.company.timezone;
  const csv = toCsv(
    ["Employee code", "Employee", "Department", "Leave type", "Paid", "From", "To", "Days", "Half day", "Reason", "Status", "Decided by", "Decided on", "Decision note", "Requested on"],
    rows.map((r) => [
      r.employee.code, fullName(r.employee), r.employee.department?.name ?? "", r.leaveType.name, r.leaveType.isPaid ? "Yes" : "No",
      ymd(r.startDate), ymd(r.endDate), r.days, r.isHalfDay ? "Yes" : "No", r.reason, humanize(r.status),
      r.decidedByName ?? "", r.decidedAt ? ymd(dayOf(r.decidedAt, tz)) : "", r.decisionNote ?? "", ymd(dayOf(r.createdAt, tz)),
    ]),
  );
  return csvResponse(`leave-requests-${ymd(dayOf(new Date(), tz))}.csv`, csv);
}
