import { CheckCircle2, Palmtree } from "lucide-react";
import { db } from "@/lib/db";
import { getTeamIds } from "@/lib/permissions";
import { addDays, fmtDate, timeAgo } from "@/lib/dates";
import { fileUrl } from "@/lib/files";
import { fullName } from "@/lib/format";
import { availableOf, leaveYearOf } from "@/lib/leave-balances";
import { Badge, EmptyState, Person, Section, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { fmtDays, fmtRange } from "@/lib/leave/format";
import type { LeaveCtx } from "@/lib/leave/queries";
import { AttachmentLink, DecisionButtons, TypeLabel } from "@/components/leave/bits";

const personSelect = {
  id: true, firstName: true, lastName: true, code: true, avatarFileId: true, managerId: true,
  designation: { select: { title: true } }, department: { select: { name: true } },
} as const;

export async function TeamTab({ ctx }: { ctx: LeaveCtx }) {
  const { s, admin, startMonth, today } = ctx;
  const teamIds = admin ? null : await getTeamIds(s);
  if (!admin && teamIds!.length === 0) {
    return <Section><EmptyState icon={<Palmtree />} title="No team members" description="Leave requests from people who report to you will appear here." /></Section>;
  }
  const scope = teamIds ? { employeeId: { in: teamIds } } : {};
  const horizon = addDays(today, 14);

  const [pending, off] = await Promise.all([
    db.leaveRequest.findMany({
      where: { companyId: s.companyId, status: "PENDING", ...scope },
      include: { leaveType: true, employee: { select: personSelect } },
      orderBy: { createdAt: "asc" },
    }),
    db.leaveRequest.findMany({
      where: { companyId: s.companyId, status: "APPROVED", startDate: { lte: horizon }, endDate: { gte: today }, ...scope },
      include: { leaveType: { select: { name: true, color: true } }, employee: { select: personSelect } },
      orderBy: [{ startDate: "asc" }, { endDate: "asc" }],
    }),
  ]);

  // Current available balance for each pending request (its own leave year).
  const balances = pending.length
    ? await db.leaveBalance.findMany({
        where: { employeeId: { in: [...new Set(pending.map((r) => r.employeeId))] }, leaveTypeId: { in: [...new Set(pending.map((r) => r.leaveTypeId))] } },
      })
    : [];
  const balanceOf = (r: (typeof pending)[number]) =>
    balances.find((b) => b.employeeId === r.employeeId && b.leaveTypeId === r.leaveTypeId && b.year === leaveYearOf(r.startDate, startMonth));

  const offToday = off.filter((r) => r.startDate <= today);
  const offLater = off.filter((r) => r.startDate > today);

  return (
    <div className="space-y-6">
      <Section title="Pending approvals" description={admin ? "Every request in the company that is waiting for a decision" : "Requests from your reporting line"} padded={false}>
        {pending.length === 0 ? (
          <EmptyState icon={<CheckCircle2 />} title="Nothing to approve" description="You are all caught up - new leave requests will show up here." />
        ) : (
          <Table>
            <THead><TR><TH>Employee</TH><TH>Leave</TH><TH>Dates</TH><TH className="text-right">Days</TH><TH>Reason</TH><TH>Balance</TH><TH /></TR></THead>
            <TBody>
              {pending.map((r) => {
                const name = fullName(r.employee);
                const bal = balanceOf(r);
                const available = bal ? availableOf(bal) : 0;
                const short = r.leaveType.isPaid && r.days > available;
                const own = r.employeeId === s.employeeId;
                const canDecide = !own || (admin && !r.employee.managerId);
                return (
                  <TR key={r.id}>
                    <TD>
                      <Person name={name} sub={r.employee.designation?.title ?? r.employee.department?.name ?? r.employee.code} src={fileUrl(r.employee.avatarFileId)} href={`/people/${r.employee.id}`} />
                    </TD>
                    <TD><TypeLabel name={r.leaveType.name} color={r.leaveType.color} className="font-medium" /></TD>
                    <TD className="whitespace-nowrap">
                      {fmtRange(r.startDate, r.endDate)}
                      <div className="text-xs text-muted">requested {timeAgo(r.createdAt)}</div>
                    </TD>
                    <TD className="text-right tabular-nums">{r.days}{r.isHalfDay && <span className="ml-1 text-xs text-muted">half</span>}</TD>
                    <TD className="max-w-[240px]">
                      <div className="line-clamp-2 break-words" title={r.reason}>{r.reason}</div>
                      <AttachmentLink fileId={r.fileId} />
                    </TD>
                    <TD className="whitespace-nowrap">
                      {r.leaveType.isPaid
                        ? <Badge tone={short ? "red" : "green"}>{fmtDays(available)} available</Badge>
                        : <Badge tone="gray">Unpaid</Badge>}
                    </TD>
                    <TD className="text-right">
                      {canDecide
                        ? <DecisionButtons id={r.id} who={name} canCancel={admin} />
                        : <span className="text-xs text-muted">Awaiting your manager</span>}
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Off today" description={fmtDate(today, { weekday: "long", day: "2-digit", month: "short" })}>
          <OffList rows={offToday} empty="Everyone is in today" />
        </Section>
        <Section title="Upcoming leave" description="Starting in the next 14 days">
          <OffList rows={offLater} empty="No approved leave coming up" />
        </Section>
      </div>
    </div>
  );
}

type OffRow = {
  id: string; startDate: Date; endDate: Date; days: number; isHalfDay: boolean;
  leaveType: { name: string; color: string };
  employee: { id: string; firstName: string; lastName: string; code: string; avatarFileId: string | null; designation: { title: string } | null; department: { name: string } | null };
};
function OffList({ rows, empty }: { rows: OffRow[]; empty: string }) {
  if (rows.length === 0) return <EmptyState icon={<Palmtree />} title={empty} />;
  return (
    <ul className="-my-2 divide-y divide-line">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
          <Person name={fullName(r.employee)} sub={r.employee.designation?.title ?? r.employee.department?.name ?? r.employee.code} src={fileUrl(r.employee.avatarFileId)} href={`/people/${r.employee.id}`} />
          <div className="text-right text-[13px]">
            <TypeLabel name={r.leaveType.name} color={r.leaveType.color} className="font-medium text-ink" />
            <div className="text-xs text-muted">
              {r.isHalfDay ? `Half day, ${fmtDate(r.startDate)}` : fmtRange(r.startDate, r.endDate)}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
