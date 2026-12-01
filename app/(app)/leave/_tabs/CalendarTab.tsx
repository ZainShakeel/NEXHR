import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { addDays, dow, eachDay, monthName, monthRange, ymd } from "@/lib/dates";
import { cn } from "@/lib/format";
import { buttonClass, Card, FilterBar } from "@/components/ui";
import { AutoSubmitSelect } from "@/components/ui/client";
import { fmtRange } from "@/lib/leave/format";
import { calendarScope, qs, type LeaveCtx } from "@/lib/leave/queries";
import { TypeLabel } from "@/components/leave/bits";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MAX_CHIPS = 4;
const NEUTRAL = "#64756d";

export async function CalendarTab({ ctx }: { ctx: LeaveCtx }) {
  const { s, sp, admin, today } = ctx;
  const m = sp.month?.match(/^(\d{4})-(\d{2})$/);
  let y = today.getUTCFullYear(), mo = today.getUTCMonth() + 1;
  if (m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 2000 && +m[1] <= 2100) { y = +m[1]; mo = +m[2]; }
  const { start, end } = monthRange(y, mo);
  const gridStart = addDays(start, -((dow(start) + 6) % 7));
  const gridEnd = addDays(end, (7 - dow(end)) % 7);
  const monthKey = (yy: number, mm: number) => `${yy}-${String(mm).padStart(2, "0")}`;
  const prev = mo === 1 ? monthKey(y - 1, 12) : monthKey(y, mo - 1);
  const next = mo === 12 ? monthKey(y + 1, 1) : monthKey(y, mo + 1);
  const dept = admin ? sp.dept : undefined;

  const scope = await calendarScope(s);
  const employeeWhere: Prisma.EmployeeWhereInput = { ...(scope.all ? {} : { id: { in: scope.ids } }), ...(dept ? { departmentId: dept } : {}) };
  const [settings, holidays, requests, departments] = await Promise.all([
    db.companySettings.findUnique({ where: { companyId: s.companyId }, select: { weekendDays: true } }),
    db.holiday.findMany({ where: { companyId: s.companyId, date: { gte: gridStart, lte: gridEnd } }, orderBy: { date: "asc" } }),
    db.leaveRequest.findMany({
      where: { companyId: s.companyId, status: { in: ["APPROVED", "PENDING"] }, startDate: { lte: end }, endDate: { gte: start }, employee: employeeWhere },
      include: { leaveType: { select: { id: true, name: true, color: true } }, employee: { select: { id: true, firstName: true, lastName: true, branchId: true } } },
      orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
    }),
    admin ? db.department.findMany({ where: { companyId: s.companyId }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [],
  ]);
  const weekend = new Set(settings?.weekendDays ?? [0, 6]);
  const team = new Set(scope.teamIds);
  // Colleagues see that someone is away, but the leave type and unapproved requests stay private.
  const detailed = (employeeId: string) => admin || employeeId === s.employeeId || team.has(employeeId);
  const visible = requests.filter((r) => r.status === "APPROVED" || detailed(r.employeeId));
  const legend = [...new Map(visible.filter((r) => detailed(r.employeeId)).map((r) => [r.leaveType.id, r.leaveType])).values()];
  const hasPending = visible.some((r) => r.status === "PENDING");
  const hasNeutral = visible.some((r) => !detailed(r.employeeId));

  const days = eachDay(gridStart, gridEnd).map((d) => {
    const key = ymd(d);
    const inMonth = d >= start && d <= end;
    const dayHolidays = holidays.filter((h) => ymd(h.date) === key);
    const isWeekend = weekend.has(dow(d));
    const chips = !inMonth || isWeekend ? [] : visible.filter((r) =>
      r.startDate <= d && r.endDate >= d && !dayHolidays.some((h) => !h.branchId || h.branchId === r.employee.branchId));
    return { d, key, inMonth, isWeekend, dayHolidays, chips };
  });
  const nav = (month: string) => `/leave?${qs({ tab: "calendar", month, dept })}`;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link href={nav(prev)} aria-label="Previous month" className={buttonClass("outline", "icon")}><ChevronLeft className="h-4 w-4" /></Link>
          <h2 className="min-w-[150px] text-center text-base font-semibold text-ink">{monthName(mo)} {y}</h2>
          <Link href={nav(next)} aria-label="Next month" className={buttonClass("outline", "icon")}><ChevronRight className="h-4 w-4" /></Link>
          <Link href={nav("")} className={buttonClass("ghost", "sm")}>Today</Link>
        </div>
        {admin ? (
          <FilterBar action="/leave">
            <input type="hidden" name="tab" value="calendar" />
            <input type="hidden" name="month" value={monthKey(y, mo)} />
            <AutoSubmitSelect name="dept" defaultValue={dept ?? ""} aria-label="Department">
              <option value="">All departments</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </AutoSubmitSelect>
          </FilterBar>
        ) : <p className="text-[13px] text-muted">Showing you, your team and your department</p>}
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <div className="min-w-[760px]">
            <div className="grid grid-cols-7 border-b border-line bg-canvas/60 text-xs font-medium uppercase tracking-wide text-muted">
              {WEEKDAYS.map((w) => <div key={w} className="px-2 py-2 text-center">{w}</div>)}
            </div>
            <div className="grid grid-cols-7">
              {days.map(({ d, key, inMonth, isWeekend, dayHolidays, chips }, i) => {
                const isToday = key === ymd(today);
                return (
                  <div key={key} className={cn("min-h-[108px] border-b border-line p-1.5", i % 7 !== 6 && "border-r", (!inMonth || isWeekend) && "bg-canvas/50", i >= days.length - 7 && "border-b-0")}>
                    <div className="mb-1 flex items-center justify-between">
                      <span className={cn("grid h-6 min-w-6 place-items-center rounded-full px-1 text-xs tabular-nums", isToday ? "bg-brand-600 font-semibold text-white" : inMonth ? "font-medium text-ink" : "text-muted/60")}>{d.getUTCDate()}</span>
                    </div>
                    {inMonth && dayHolidays.map((h) => (
                      <div key={h.id} title={h.name} className="mb-1 truncate rounded bg-violet-50 px-1.5 py-0.5 text-[11px] font-medium text-violet-700">{h.name}</div>
                    ))}
                    {chips.slice(0, MAX_CHIPS).map((r) => {
                      const show = detailed(r.employeeId);
                      const color = show ? r.leaveType.color : NEUTRAL;
                      const pending = r.status === "PENDING";
                      const who = `${r.employee.firstName} ${r.employee.lastName.charAt(0)}.`.trim();
                      return (
                        <div key={r.id}
                          title={`${r.employee.firstName} ${r.employee.lastName} - ${show ? r.leaveType.name : "On leave"}${r.isHalfDay ? " (half day)" : ""}, ${fmtRange(r.startDate, r.endDate)}${pending ? " - awaiting approval" : ""}`}
                          className={cn("mb-1 truncate rounded border-l-[3px] px-1.5 py-0.5 text-[11px] font-medium text-ink", pending && "border border-l-[3px] border-dashed opacity-70")}
                          style={{ borderColor: color, backgroundColor: pending ? "transparent" : `${color}26` }}>
                          {who}{r.isHalfDay && <span className="font-normal text-muted"> ½</span>}
                        </div>
                      );
                    })}
                    {chips.length > MAX_CHIPS && (
                      <div className="px-1 text-[11px] text-muted" title={chips.slice(MAX_CHIPS).map((r) => `${r.employee.firstName} ${r.employee.lastName}`).join(", ")}>+{chips.length - MAX_CHIPS} more</div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line px-4 py-3 text-xs text-muted">
          {visible.length === 0 && <span>No leave booked in {monthName(mo)} {y}.</span>}
          {legend.map((t) => <TypeLabel key={t.id} name={t.name} color={t.color} />)}
          {hasNeutral && <TypeLabel name="On leave" color={NEUTRAL} />}
          {hasPending && <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm border border-dashed border-slate-400" />Awaiting approval</span>}
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-violet-200" />Holiday</span>
        </div>
      </Card>
    </>
  );
}
