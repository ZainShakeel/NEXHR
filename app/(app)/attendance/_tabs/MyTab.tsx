import { CalendarCheck, CalendarX, Clock, Hourglass, Palmtree, Timer } from "lucide-react";
import { db } from "@/lib/db";
import type { Session } from "@/lib/session";
import { getDayMatrix, summarize } from "@/lib/calendar";
import { dow, fmtMinutes, monthRange, timeInTz, today, ymd } from "@/lib/dates";
import { cn, num } from "@/lib/format";
import { Button, EmptyState, Field, FormGrid, Input, Section, Select, StatCard, Textarea } from "@/components/ui";
import { ActionForm, Modal } from "@/components/ui/client";
import { PunchCard } from "@/components/attendance/PunchCard";
import { CODE_CELL, CODE_DAY_BG, parseMonth, REQUEST_TYPES } from "@/lib/attendance/ui";
import { requestCorrection } from "../actions";
import { dayTitle, Legend, MonthNav, RequestsTable, type SP } from "./shared";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export async function MyTab({ s, sp }: { s: Session; sp: SP }) {
  const employeeId = s.employeeId!;
  const tz = s.company.timezone;
  const { year, month, value } = parseMonth(sp.month, tz);
  const { start, end } = monthRange(year, month);
  const t = today(tz);

  const [matrix, requests] = await Promise.all([
    getDayMatrix(s.companyId, { from: start, to: end, employeeIds: [employeeId] }),
    db.attendanceRequest.findMany({
      where: { companyId: s.companyId, employeeId },
      include: { employee: { select: { id: true, firstName: true, lastName: true, code: true, department: { select: { name: true } } } } },
      orderBy: { createdAt: "desc" }, take: 20,
    }),
  ]);
  const days = matrix.get(employeeId) ?? [];
  const sum = summarize(days);
  const blanks = days.length ? dow(days[0].date) : 0;

  const requestModal = (
    <Modal trigger={<Button variant="outline">Request correction</Button>} title="Request an attendance correction" description="Your manager or HR will review it. Approved requests update your attendance.">
      <ActionForm action={requestCorrection} submitLabel="Send request">
        <FormGrid cols={2}>
          <Field label="Type" required>
            <Select name="type" defaultValue="MISSED_PUNCH">{REQUEST_TYPES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</Select>
          </Field>
          <Field label="Date" required><Input type="date" name="date" required max={ymd(t)} defaultValue={ymd(t)} /></Field>
          <Field label="Check-in time"><Input type="time" name="inTime" /></Field>
          <Field label="Check-out time"><Input type="time" name="outTime" /></Field>
        </FormGrid>
        <p className="text-xs text-muted">Fill only the time that needs fixing. For work from home you can leave both empty to be marked present for your shift hours.</p>
        <Field label="Reason" required><Textarea name="reason" required maxLength={500} placeholder="e.g. Forgot to check out, was at a client meeting" /></Field>
      </ActionForm>
    </Modal>
  );

  return (
    <div className="space-y-5">
      <PunchCard />

      <MonthNav tab="my" value={value} year={year} month={month} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Present" value={num(sum.present, 1)} hint={`of ${sum.workingDays} working days`} icon={<CalendarCheck />} tone="green" />
        <StatCard label="Late" value={sum.lateCount} hint={sum.lateMinutes ? `${fmtMinutes(sum.lateMinutes)} in total` : "arrivals after grace"} icon={<Timer />} tone="amber" />
        <StatCard label="Absent" value={num(sum.absent, 1)} hint={sum.halfDays ? `${sum.halfDays} half day${sum.halfDays === 1 ? "" : "s"}` : "days"} icon={<CalendarX />} tone="red" />
        <StatCard label="Leave" value={num(sum.paidLeave + sum.unpaidLeave, 1)} hint={sum.unpaidLeave ? `${num(sum.unpaidLeave, 1)} unpaid` : "days"} icon={<Palmtree />} tone="blue" />
        <StatCard label="Worked" value={fmtMinutes(sum.workedMinutes)} hint="hours this month" icon={<Clock />} tone="brand" />
        <StatCard label="Overtime" value={fmtMinutes(sum.overtimeMinutes)} hint={sum.overtimeMinutes ? `${fmtMinutes(sum.approvedOvertimeMinutes)} approved` : "none this month"} icon={<Hourglass />} tone="purple" />
      </div>

      <Section title="Month calendar" actions={requestModal}>
        <div className="overflow-x-auto">
          <div className="min-w-[640px]">
            <div className="mb-1.5 grid grid-cols-7 gap-1.5 text-center text-xs font-medium uppercase tracking-wide text-muted">
              {WEEKDAYS.map((w) => <div key={w}>{w}</div>)}
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {Array.from({ length: blanks }, (_, i) => <div key={`b${i}`} />)}
              {days.map((d) => {
                const a = d.attendance;
                const isToday = d.ymd === ymd(t);
                return (
                  <div key={d.ymd} title={dayTitle(d, tz)} className={cn("min-h-[76px] rounded-lg border p-2", CODE_DAY_BG[d.code], isToday && "ring-2 ring-brand-500/60")}>
                    <div className="flex items-center justify-between">
                      <span className={cn("text-sm font-semibold", d.code === "-" ? "text-muted" : "text-ink")}>{d.date.getUTCDate()}</span>
                      {d.code !== "-" && <span className={cn("rounded px-1.5 text-[10px] font-semibold leading-[18px]", CODE_CELL[d.code])}>{d.code}</span>}
                    </div>
                    <div className="mt-1.5 text-[11px] leading-4 text-muted tabular-nums">
                      {a?.checkIn ? <>{timeInTz(a.checkIn, tz)} – {a.checkOut ? timeInTz(a.checkOut, tz) : "…"}</> : d.holiday ? <span className="line-clamp-2">{d.holiday}</span> : d.leave ? <span className="line-clamp-2">{d.leave.typeName}</span> : null}
                      {a?.checkOut && <div>{fmtMinutes(a.workedMinutes)}</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <div className="mt-4"><Legend /></div>
      </Section>

      <Section title="My correction requests" description="Missed punches, time corrections and work-from-home days" padded={false}>
        {requests.length === 0
          ? <EmptyState title="No requests yet" description="If a punch is missing or wrong, use Request correction and your manager will review it." />
          : <RequestsTable rows={requests} tz={tz} mode="mine" />}
      </Section>
    </div>
  );
}
