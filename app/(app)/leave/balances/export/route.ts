import { db } from "@/lib/db";
import { getSession } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { csvResponse, fullName, round2, toCsv } from "@/lib/format";
import { availableOf } from "@/lib/leave-balances";
import { getLeaveContext, leaveYearLabel } from "@/lib/leave/balances";
import { balanceEmployeeWhere } from "@/lib/leave/queries";

/** CSV of the employees x leave types balance matrix for one leave year (admin only). */
export async function GET(req: Request) {
  const s = await getSession();
  if (!s) return new Response("Unauthorized", { status: 401 });
  if (!isAdmin(s)) return new Response("Forbidden", { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const lc = await getLeaveContext(s.companyId, s.company.timezone);
  const requested = Number(sp.year);
  const year = Number.isInteger(requested) && requested >= 2000 && requested <= 2100 ? requested : lc.year;

  const [types, employees] = await Promise.all([
    db.leaveType.findMany({ where: { companyId: s.companyId, isActive: true }, orderBy: { name: "asc" } }),
    db.employee.findMany({
      where: balanceEmployeeWhere(s.companyId, sp), orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      select: { id: true, firstName: true, lastName: true, code: true, department: { select: { name: true } } },
    }),
  ]);
  const balances = await db.leaveBalance.findMany({ where: { year, employee: balanceEmployeeWhere(s.companyId, sp), leaveTypeId: { in: types.map((t) => t.id) } } });
  const byKey = new Map(balances.map((b) => [`${b.employeeId}|${b.leaveTypeId}`, b]));

  const headers = ["Employee code", "Employee", "Department", "Leave year"];
  for (const t of types) headers.push(`${t.name} - entitled`, `${t.name} - used`, `${t.name} - available`);
  const label = leaveYearLabel(year, lc.startMonth);
  const rows = employees.map((e) => {
    const row: (string | number)[] = [e.code, fullName(e), e.department?.name ?? "", label];
    for (const t of types) {
      const b = byKey.get(`${e.id}|${t.id}`);
      if (!b) row.push("", "", "");
      else row.push(round2(b.allocated + b.carried + b.adjusted), round2(b.used), t.isPaid ? availableOf(b) : "");
    }
    return row;
  });
  return csvResponse(`leave-balances-${label}.csv`, toCsv(headers, rows));
}
