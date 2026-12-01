import { CheckCheck, Hourglass, Timer } from "lucide-react";
import { db } from "@/lib/db";
import type { Session } from "@/lib/session";
import { dow, fmtDate, fmtMinutes, fmtTime, monthRange } from "@/lib/dates";
import { fullName } from "@/lib/format";
import { Badge, EmptyState, Person, Section, StatCard, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { ActionButton } from "@/components/ui/client";
import { getPolicy } from "@/lib/attendance/engine";
import { monthLabelOf, parseMonth } from "@/lib/attendance/ui";
import { approveAllOvertime, setOvertimeApproved } from "../actions";
import { MonthNav, type SP } from "./shared";

/** Overtime approval (admin) — only approved overtime is paid by payroll. */
export async function OvertimeTab({ s, sp }: { s: Session; sp: SP }) {
  const tz = s.company.timezone;
  const { year, month, value } = parseMonth(sp.month, tz);
  const { start, end } = monthRange(year, month);
  const [rows, policy] = await Promise.all([
    db.attendance.findMany({
      where: { companyId: s.companyId, date: { gte: start, lte: end }, overtimeMinutes: { gt: 0 } },
      include: { employee: { select: { id: true, firstName: true, lastName: true, code: true, department: { select: { name: true } } } } },
      orderBy: [{ overtimeApproved: "asc" }, { date: "desc" }], take: 1000,
    }),
    getPolicy(s.companyId),
  ]);
  const weekend = new Set(policy.weekendDays);
  const total = rows.reduce((a, r) => a + r.overtimeMinutes, 0);
  const approved = rows.filter((r) => r.overtimeApproved).reduce((a, r) => a + r.overtimeMinutes, 0);
  const pendingCount = rows.filter((r) => !r.overtimeApproved).length;

  return (
    <div className="space-y-5">
      <MonthNav tab="overtime" value={value} year={year} month={month} />
      {!policy.overtimeEnabled && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Overtime is switched off in Settings → Attendance → Policy, so new punches do not record overtime. Entries below were recorded earlier.
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Overtime recorded" value={fmtMinutes(total)} hint={`${rows.length} entr${rows.length === 1 ? "y" : "ies"} in ${monthLabelOf(year, month)}`} icon={<Hourglass />} />
        <StatCard label="Approved" value={fmtMinutes(approved)} hint="paid by payroll" icon={<CheckCheck />} tone="green" />
        <StatCard label="Pending approval" value={fmtMinutes(total - approved)} hint={`${pendingCount} entr${pendingCount === 1 ? "y" : "ies"} not paid yet`} icon={<Timer />} tone="amber" />
      </div>
      <Section padded={false} title="Overtime entries" description="Only approved overtime is paid by payroll."
        actions={pendingCount > 0 && <ActionButton action={approveAllOvertime.bind(null, value)} variant="primary" confirm={`Approve all ${pendingCount} pending overtime entries for ${monthLabelOf(year, month)}?`}>Approve all ({pendingCount})</ActionButton>}>
        {rows.length === 0 ? <EmptyState icon={<Hourglass />} title="No overtime this month" description={`Overtime is recorded when someone works at least ${policy.overtimeMinMinutes} minutes past their shift, or on a weekend or holiday.`} /> : (
          <Table>
            <THead><TR><TH>Employee</TH><TH>Date</TH><TH>In</TH><TH>Out</TH><TH>Worked</TH><TH>Overtime</TH><TH>Status</TH><TH className="text-right">Actions</TH></TR></THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.id}>
                  <TD><Person name={fullName(r.employee)} sub={[r.employee.code, r.employee.department?.name].filter(Boolean).join(" · ")} href={`/people/${r.employee.id}`} /></TD>
                  <TD className="whitespace-nowrap">
                    {fmtDate(r.date, { weekday: "short", day: "2-digit", month: "short" })}
                    {weekend.has(dow(r.date)) && <Badge tone="gray" className="ml-1.5">Weekend</Badge>}
                  </TD>
                  <TD className="whitespace-nowrap tabular-nums">{fmtTime(r.checkIn, tz)}</TD>
                  <TD className="whitespace-nowrap tabular-nums">{fmtTime(r.checkOut, tz)}</TD>
                  <TD className="whitespace-nowrap tabular-nums">{fmtMinutes(r.workedMinutes)}</TD>
                  <TD className="whitespace-nowrap font-medium tabular-nums">{fmtMinutes(r.overtimeMinutes)}</TD>
                  <TD>{r.overtimeApproved ? <Badge tone="green">Approved</Badge> : <Badge tone="amber">Pending</Badge>}</TD>
                  <TD className="text-right">
                    {r.overtimeApproved
                      ? <ActionButton action={setOvertimeApproved.bind(null, r.id, false)} variant="ghost">Unapprove</ActionButton>
                      : <ActionButton action={setOvertimeApproved.bind(null, r.id, true)} variant="outline">Approve</ActionButton>}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Section>
    </div>
  );
}
