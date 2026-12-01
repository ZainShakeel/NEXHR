import { CalendarDays, CalendarOff, PartyPopper } from "lucide-react";
import { db } from "@/lib/db";
import { diffDays, fmtDate } from "@/lib/dates";
import { round2 } from "@/lib/format";
import { availableOf } from "@/lib/leave-balances";
import { Badge, Card, EmptyState, Section, StatusBadge, Table, TBody, TD, TH, THead, TR } from "@/components/ui";
import { ActionButton } from "@/components/ui/client";
import { ACTIVE_STATUSES, ensureBalancesWithCarry, leaveYearLabel, pendingByType } from "@/lib/leave/balances";
import { fmtDays, fmtRange } from "@/lib/leave/format";
import { PAGE_SIZE, pageOf, type LeaveCtx } from "@/lib/leave/queries";
import { AttachmentLink, Mini, Pagination, TypeLabel } from "@/components/leave/bits";
import { cancelLeaveRequest } from "../actions";

export async function MyLeaveTab({ ctx }: { ctx: LeaveCtx }) {
  const { s, sp, year, startMonth, today } = ctx;
  const employeeId = s.employeeId;
  if (!employeeId) return null;
  const me = await db.employee.findFirst({ where: { id: employeeId, companyId: s.companyId }, select: { branchId: true, status: true } });
  if (!me) return null;
  if (ACTIVE_STATUSES.includes(me.status)) await ensureBalancesWithCarry(s.companyId, employeeId, year, s.company.timezone);

  const page = pageOf(sp);
  const [balances, pending, total, requests, holidays] = await Promise.all([
    db.leaveBalance.findMany({ where: { employeeId, year, leaveType: { isActive: true } }, include: { leaveType: true }, orderBy: { leaveType: { name: "asc" } } }),
    pendingByType(employeeId, year, startMonth),
    db.leaveRequest.count({ where: { companyId: s.companyId, employeeId } }),
    db.leaveRequest.findMany({
      where: { companyId: s.companyId, employeeId }, include: { leaveType: { select: { name: true, color: true } } },
      orderBy: [{ startDate: "desc" }, { createdAt: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
    }),
    db.holiday.findMany({
      where: { companyId: s.companyId, date: { gte: today }, OR: [{ branchId: null }, ...(me.branchId ? [{ branchId: me.branchId }] : [])] },
      orderBy: { date: "asc" }, take: 6,
    }),
  ]);

  return (
    <div className="space-y-6">
      {balances.length === 0 ? (
        <Card><EmptyState icon={<CalendarDays />} title="No leave balances yet" description="Your leave balances will appear here once HR has set up the leave policy." /></Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {balances.map((b) => {
            const t = b.leaveType;
            const total = round2(b.allocated + b.carried + b.adjusted);
            const available = availableOf(b);
            const waiting = pending.get(t.id) ?? 0;
            const pctUsed = total > 0 ? Math.min(100, (b.used / total) * 100) : 0;
            const pctPending = total > 0 ? Math.min(100 - pctUsed, (waiting / total) * 100) : 0;
            return (
              <Card key={b.id} className="overflow-hidden">
                <div className="h-1" style={{ backgroundColor: t.color }} />
                <div className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-ink">{t.name}</div>
                      <div className="text-xs text-muted">{t.code} · {t.isPaid ? "Paid" : "Unpaid"}</div>
                    </div>
                    {b.carried > 0 && <Badge tone="blue">+{round2(b.carried)} carried</Badge>}
                  </div>
                  {t.isPaid ? (
                    <>
                      <div className="mt-3 flex items-baseline gap-1.5">
                        <span className="text-3xl font-semibold tracking-tight tabular-nums" style={{ color: t.color }}>{available}</span>
                        <span className="text-[13px] text-muted">of {total} {total === 1 ? "day" : "days"} available</span>
                      </div>
                      <div className="mt-3 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${b.used} used, ${waiting} pending of ${total}`}>
                        <div className="h-full" style={{ width: `${pctUsed}%`, backgroundColor: t.color }} />
                        <div className="h-full opacity-40" style={{ width: `${pctPending}%`, backgroundColor: t.color }} />
                      </div>
                    </>
                  ) : (
                    <div className="mt-3 flex items-baseline gap-1.5">
                      <span className="text-3xl font-semibold tracking-tight tabular-nums" style={{ color: t.color }}>{round2(b.used)}</span>
                      <span className="text-[13px] text-muted">{b.used === 1 ? "day" : "days"} taken · no limit</span>
                    </div>
                  )}
                  <div className="mt-3 grid grid-cols-3 gap-2 border-t border-line pt-3">
                    <Mini label="Allocated">{t.isPaid ? total : "-"}</Mini>
                    <Mini label="Used">{round2(b.used)}</Mini>
                    <Mini label="Pending">{waiting}</Mini>
                  </div>
                  {t.isPaid && (b.carried !== 0 || b.adjusted !== 0) && (
                    <div className="mt-2 text-xs text-muted">
                      {round2(b.allocated)} allocated{b.carried !== 0 && ` + ${round2(b.carried)} carried forward`}{b.adjusted !== 0 && ` ${b.adjusted > 0 ? "+" : "-"} ${Math.abs(round2(b.adjusted))} adjusted`}
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <Section title="My requests" description={`Balances shown above are for leave year ${leaveYearLabel(year, startMonth)}`} padded={false} className="min-w-0">
          {requests.length === 0 ? (
            <EmptyState icon={<CalendarOff />} title="No leave requests yet" description='Use "Apply for leave" to send your first request.' />
          ) : (
            <>
              <Table>
                <THead><TR><TH>Type</TH><TH>Dates</TH><TH className="text-right">Days</TH><TH>Reason</TH><TH>Status</TH><TH /></TR></THead>
                <TBody>
                  {requests.map((r) => {
                    const cancellable = r.status === "PENDING" || (r.status === "APPROVED" && r.startDate > today);
                    return (
                      <TR key={r.id}>
                        <TD><TypeLabel name={r.leaveType.name} color={r.leaveType.color} className="font-medium" /></TD>
                        <TD className="whitespace-nowrap">{fmtRange(r.startDate, r.endDate)}</TD>
                        <TD className="text-right tabular-nums">{r.days}{r.isHalfDay && <span className="ml-1 text-xs text-muted">half</span>}</TD>
                        <TD className="max-w-[260px]">
                          <div className="truncate" title={r.reason}>{r.reason}</div>
                          <AttachmentLink fileId={r.fileId} />
                        </TD>
                        <TD>
                          <StatusBadge status={r.status} />
                          {r.status !== "PENDING" && (r.decidedByName || r.decisionNote) && (
                            <div className="mt-0.5 max-w-[220px] text-xs text-muted">
                              {r.decidedByName && <>by {r.decidedByName}</>}{r.decisionNote && <>{r.decidedByName ? " - " : ""}{r.decisionNote}</>}
                            </div>
                          )}
                        </TD>
                        <TD className="text-right">
                          {cancellable && (
                            <ActionButton action={cancelLeaveRequest.bind(null, r.id)} variant="ghost"
                              confirm={r.status === "APPROVED" ? `Cancel this approved leave? ${fmtDays(r.days)} will be returned to your balance.` : "Withdraw this leave request?"}>
                              Cancel
                            </ActionButton>
                          )}
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
              <Pagination base="/leave" params={{ tab: "mine" }} page={page} total={total} pageSize={PAGE_SIZE} />
            </>
          )}
        </Section>

        <Section title="Upcoming holidays">
          {holidays.length === 0 ? (
            <EmptyState icon={<PartyPopper />} title="No upcoming holidays" description="Public holidays added by HR will show here." />
          ) : (
            <ul className="-my-1 divide-y divide-line">
              {holidays.map((h) => {
                const inDays = diffDays(h.date, today);
                return (
                  <li key={h.id} className="flex items-center gap-3 py-2.5">
                    <div className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-violet-50 text-violet-700">
                      <span className="text-[10px] font-semibold uppercase leading-none">{fmtDate(h.date, { month: "short" })}</span>
                      <span className="text-base font-semibold leading-none">{fmtDate(h.date, { day: "2-digit" })}</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-ink">{h.name}{h.isOptional && <span className="ml-1.5 text-xs font-normal text-muted">(optional)</span>}</div>
                      <div className="text-xs text-muted">{fmtDate(h.date, { weekday: "long" })} · {inDays === 0 ? "today" : inDays === 1 ? "tomorrow" : `in ${inDays} days`}</div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}
