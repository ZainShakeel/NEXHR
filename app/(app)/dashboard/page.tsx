import { Banknote, Briefcase, Cake, CalendarCheck, CalendarOff, ClipboardCheck, PartyPopper, UserCheck, Users } from "lucide-react";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/session";
import { getTeamIds, isAdmin } from "@/lib/permissions";
import { getDayMatrix, type DayInfo } from "@/lib/calendar";
import { addDays, addMonths, dateOnly, diffDays, fmtDate, monthName, timeAgo, timeInTz, today } from "@/lib/dates";
import { availableOf, leaveYearOf } from "@/lib/leave-balances";
import { fileUrl } from "@/lib/files";
import { fullName, humanize, money, num, round2 } from "@/lib/format";
import { dailySeries } from "@/lib/reports/time";
import { Avatar, Badge, PageHeader, Progress, Section, StatCard, StatusBadge } from "@/components/ui";
import { PunchCard } from "@/components/attendance/PunchCard";
import { LatestAnnouncements } from "@/components/announcements/LatestAnnouncements";
import { Chart } from "@/components/charts/Charts";
import { ActionTile, List, MiniEmpty, More, Row, SetupChecklist, type SetupStep } from "@/components/dashboard/parts";

export const metadata = { title: "Dashboard" };

const ACTIVE = ["PROBATION", "ACTIVE", "NOTICE_PERIOD"];
const none = <T,>(): Promise<T[]> => Promise.resolve([]);

/** Next occurrence (on or after `now`) of the month/day of `d`. */
function nextOccurrence(d: Date, now: Date) {
  const at = (y: number) => dateOnly(y, d.getUTCMonth() + 1, d.getUTCDate());
  const t = at(now.getUTCFullYear());
  return t < now ? at(now.getUTCFullYear() + 1) : t;
}
const dayLabel = (d: Date, now: Date) => { const n = diffDays(d, now); return n === 0 ? "Today" : n === 1 ? "Tomorrow" : fmtDate(d, { weekday: "short", day: "numeric", month: "short" }); };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const cid = s.companyId, tz = s.company.timezone, cur = s.company.currency;
  const now = today(tz);
  const admin = isAdmin(s);
  const me = s.employeeId;
  const welcome = admin && sp.welcome === "1";

  const [settings, teamIds, self] = await Promise.all([
    db.companySettings.findUnique({ where: { companyId: cid }, select: { leaveYearStartMonth: true } }),
    admin ? Promise.resolve<string[]>([]) : getTeamIds(s),
    me ? db.employee.findFirst({ where: { id: me, companyId: cid }, select: { departmentId: true, branchId: true } }) : null,
  ]);
  const manager = !admin && teamIds.length > 0;
  const leaveYear = leaveYearOf(now, settings?.leaveYearStartMonth ?? 1);
  const recent = new Date(Date.now() - 30 * 86_400_000);
  const mine = { employeeId: me ?? "", OR: [{ status: "PENDING" as const }, { createdAt: { gte: recent } }] };
  const pendingIn = (ids: string[] | null) => ({ companyId: cid, status: "PENDING" as const, ...(ids ? { employeeId: { in: ids } } : {}) });
  const scope = admin ? null : teamIds;
  const lead = admin || manager;
  // Who may appear in "on leave today": everyone for admins, own department + reporting line otherwise.
  const leaveScope = admin ? {} : { OR: [...(self?.departmentId ? [{ departmentId: self.departmentId }] : []), { id: { in: [...teamIds, ...(me ? [me] : [])] } }] };

  // One batch for everything on the page.
  const [
    people, holidays, onLeave,
    balances, myLeave, myAttendance, myExpenses, myLoans, myTasks, myTaskCount,
    pLeave, pAttendance, pExpenses, reviewsToGive, teamMatrix,
    matrix, pLoans, pSeparations, openTickets, openings, runs, activity, setup,
  ] = await Promise.all([
    db.employee.findMany({
      where: { companyId: cid },
      select: { id: true, firstName: true, lastName: true, dateOfBirth: true, joinDate: true, exitDate: true, status: true, probationEndDate: true, contractEndDate: true, avatarFileId: true, department: { select: { name: true } }, designation: { select: { title: true } } },
    }),
    db.holiday.findMany({ where: { companyId: cid, date: { gte: now }, ...(self ? { OR: [{ branchId: null }, { branchId: self.branchId ?? "-" }] } : {}) }, orderBy: { date: "asc" }, take: 5 }),
    admin || me ? db.leaveRequest.findMany({
      where: { companyId: cid, status: "APPROVED", startDate: { lte: now }, endDate: { gte: now }, employee: { companyId: cid, status: { in: ["PROBATION", "ACTIVE", "NOTICE_PERIOD"] }, ...leaveScope } },
      select: { id: true, endDate: true, isHalfDay: true, leaveType: { select: { name: true } }, employee: { select: { id: true, firstName: true, lastName: true, avatarFileId: true, department: { select: { name: true } } } } },
      orderBy: { endDate: "asc" }, take: 12,
    }) : none<never>(),

    me ? db.leaveBalance.findMany({ where: { employeeId: me, year: leaveYear, leaveType: { companyId: cid, isActive: true } }, include: { leaveType: { select: { name: true, color: true, isPaid: true } } } }) : none<never>(),
    me ? db.leaveRequest.findMany({ where: { companyId: cid, ...mine }, include: { leaveType: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 4 }) : none<never>(),
    me ? db.attendanceRequest.findMany({ where: { companyId: cid, ...mine }, orderBy: { createdAt: "desc" }, take: 4 }) : none<never>(),
    me ? db.expenseClaim.findMany({ where: { companyId: cid, ...mine }, orderBy: { createdAt: "desc" }, take: 4 }) : none<never>(),
    me ? db.loan.findMany({ where: { companyId: cid, ...mine }, orderBy: { createdAt: "desc" }, take: 4 }) : none<never>(),
    me ? db.employeeTask.findMany({ where: { companyId: cid, assigneeId: me, status: "PENDING" }, include: { employee: { select: { firstName: true, lastName: true } } }, orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }], take: 6 }) : none<never>(),
    me ? db.employeeTask.count({ where: { companyId: cid, assigneeId: me, status: "PENDING" } }) : 0,

    lead ? db.leaveRequest.count({ where: pendingIn(scope) }) : 0,
    lead ? db.attendanceRequest.count({ where: pendingIn(scope) }) : 0,
    lead ? db.expenseClaim.count({ where: pendingIn(scope) }) : 0,
    me && lead ? db.review.count({ where: { companyId: cid, reviewerId: me, status: "PENDING_MANAGER" } }) : 0,
    manager ? getDayMatrix(cid, { from: now, to: now, employeeIds: teamIds }) : null,

    admin ? getDayMatrix(cid, { from: addDays(now, -13), to: now }) : null,
    admin ? db.loan.count({ where: pendingIn(null) }) : 0,
    admin ? db.separation.count({ where: pendingIn(null) }) : 0,
    admin ? db.ticket.count({ where: { companyId: cid, status: { in: ["OPEN", "IN_PROGRESS"] } } }) : 0,
    admin ? db.jobOpening.aggregate({ where: { companyId: cid, status: "OPEN" }, _sum: { openings: true }, _count: { _all: true } }) : null,
    admin ? db.payrollRun.findMany({ where: { companyId: cid }, orderBy: [{ year: "desc" }, { month: "desc" }], take: 6 }) : none<never>(),
    admin ? db.auditLog.findMany({ where: { companyId: cid }, orderBy: { createdAt: "desc" }, take: 8 }) : none<never>(),
    welcome ? Promise.all([
      db.department.count({ where: { companyId: cid } }), db.branch.count({ where: { companyId: cid } }), db.shift.count({ where: { companyId: cid } }),
      db.holiday.count({ where: { companyId: cid } }), db.leaveType.count({ where: { companyId: cid, isActive: true } }),
      db.salaryStructure.count({ where: { isCurrent: true, employee: { companyId: cid } } }), db.payrollRun.count({ where: { companyId: cid } }),
    ]) : null,
  ]);

  // ── Derived: people ──
  const active = people.filter((p) => ACTIVE.includes(p.status));
  const horizon = addDays(now, 14);
  const birthdays = active.filter((p) => p.dateOfBirth).map((p) => ({ p, on: nextOccurrence(p.dateOfBirth!, now) })).filter((x) => x.on <= horizon).sort((a, b) => a.on.getTime() - b.on.getTime());
  const anniversaries = active.map((p) => { const on = nextOccurrence(p.joinDate, now); return { p, on, years: on.getUTCFullYear() - p.joinDate.getUTCFullYear() }; })
    .filter((x) => x.on <= horizon && x.years >= 1).sort((a, b) => a.on.getTime() - b.on.getTime());

  // ── Derived: my requests ──
  const myRequests = [
    ...myLeave.map((r) => ({ id: r.id, at: r.createdAt, status: r.status as string, href: "/leave", title: r.leaveType.name, sub: `${fmtDate(r.startDate)}${r.endDate > r.startDate ? ` to ${fmtDate(r.endDate)}` : ""} · ${num(r.days, 1)} day${r.days === 1 ? "" : "s"}` })),
    ...myAttendance.map((r) => ({ id: r.id, at: r.createdAt, status: r.status as string, href: "/attendance?tab=requests", title: `Attendance: ${humanize(r.type).toLowerCase()}`, sub: fmtDate(r.date) })),
    ...myExpenses.map((r) => ({ id: r.id, at: r.createdAt, status: r.status as string, href: "/expenses", title: `Expense: ${r.title}`, sub: money(r.amount, cur) })),
    ...myLoans.map((r) => ({ id: r.id, at: r.createdAt, status: r.status as string, href: "/loans", title: humanize(r.type), sub: money(r.amount, cur) })),
  ].sort((a, b) => (a.status === "PENDING" ? 0 : 1) - (b.status === "PENDING" ? 0 : 1) || b.at.getTime() - a.at.getTime()).slice(0, 6);
  const myBalances = balances.map((b) => ({ ...b, total: round2(b.allocated + b.carried + b.adjusted), available: availableOf(b) })).filter((b) => b.total > 0 || b.used > 0).sort((a, b) => b.total - a.total).slice(0, 4);

  // ── Derived: team attendance today (managers) ──
  const team = { in: 0, late: 0, leave: 0, notIn: 0, off: 0 };
  if (teamMatrix) for (const days of teamMatrix.values()) {
    const d: DayInfo | undefined = days[0];
    if (!d || !d.employed) continue;
    if (d.code === "P" || d.code === "HD") team.in++;
    else if (d.code === "L") team.late++;
    else if (d.code === "LV" || d.code === "UL") team.leave++;
    else if (d.code === "H" || d.code === "W") team.off++;
    else team.notIn++;
  }
  const teamSize = team.in + team.late + team.leave + team.notIn + team.off;

  // ── Derived: admin analytics ──
  const series = matrix ? dailySeries(matrix) : [];
  const todayRow = series.at(-1);
  const inToday = todayRow ? todayRow.present + todayRow.late : 0;
  const leaveToday = todayRow?.leave ?? 0;
  const pendingTotal = pLeave + pAttendance + pExpenses + pLoans + pSeparations;
  const lastRun = runs[0];
  const trend = admin ? Array.from({ length: 12 }, (_, i) => {
    const first = addMonths(dateOnly(now.getUTCFullYear(), now.getUTCMonth() + 1, 1), i - 11);
    const end = i === 11 ? now : addDays(addMonths(first, 1), -1);
    return { name: fmtDate(first, { month: "short", year: "2-digit" }), headcount: people.filter((p) => p.joinDate <= end && (!p.exitDate || p.exitDate > end)).length };
  }) : [];
  const deptCounts = new Map<string, number>();
  for (const p of active) { const k = p.department?.name ?? "No department"; deptCounts.set(k, (deptCounts.get(k) ?? 0) + 1); }
  const byDept = [...deptCounts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  const joiners = active.filter((p) => p.joinDate <= now).sort((a, b) => b.joinDate.getTime() - a.joinDate.getTime()).slice(0, 5);
  const in30 = addDays(now, 30);
  const milestones = [
    ...active.filter((p) => p.status === "PROBATION" && p.probationEndDate && p.probationEndDate >= now && p.probationEndDate <= in30).map((p) => ({ p, on: p.probationEndDate!, kind: "Probation ends" })),
    ...active.filter((p) => p.contractEndDate && p.contractEndDate >= now && p.contractEndDate <= in30).map((p) => ({ p, on: p.contractEndDate!, kind: "Contract expires" })),
  ].sort((a, b) => a.on.getTime() - b.on.getTime());

  let steps: SetupStep[] = [];
  if (setup) {
    const [departments, branches, shifts, holidayCount, leaveTypes, salaries, payrolls] = setup;
    steps = [
      { title: "Add your employees", description: people.length ? `${people.length} added so far` : "Add people one by one or import a CSV", href: "/people", done: people.length > 0 },
      { title: "Set up departments and branches", description: `${departments} department${departments === 1 ? "" : "s"}, ${branches} branch${branches === 1 ? "" : "es"}`, href: "/settings/organization", done: departments > 0 && branches > 0 },
      { title: "Configure shifts and holidays", description: `${shifts} shift${shifts === 1 ? "" : "s"}, ${holidayCount} holiday${holidayCount === 1 ? "" : "s"}`, href: "/settings/attendance", done: shifts > 0 && holidayCount > 0 },
      { title: "Review leave types", description: `${leaveTypes} active leave type${leaveTypes === 1 ? "" : "s"}`, href: "/settings/leave", done: leaveTypes > 0 },
      { title: "Set salaries", description: salaries ? `${salaries} employee${salaries === 1 ? "" : "s"} with a salary structure` : "Give each employee a salary structure", href: "/payroll", done: salaries > 0 && salaries >= active.length },
      { title: "Run your first payroll", description: payrolls ? "Payroll has been run" : "Generate payslips for the month", href: "/payroll", done: payrolls > 0 },
    ];
  }

  const hour = Number(timeInTz(new Date(), tz).slice(0, 2));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const avatar = (p: { avatarFileId: string | null }) => fileUrl(p.avatarFileId);

  return (
    <>
      <PageHeader title={`${greeting}, ${s.name.split(" ")[0]}`} description={`${fmtDate(now, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} · ${s.company.name}`} />

      {welcome && <SetupChecklist company={s.company.name} steps={steps} />}

      {/* ── Admin KPIs ── */}
      {admin && (
        <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <StatCard label="Active headcount" value={num(active.length)} hint={`${active.filter((p) => p.status === "PROBATION").length} on probation`} icon={<Users />} href="/people" />
          <StatCard label="Present today" value={todayRow && todayRow.expected > 0 ? `${Math.round((inToday / todayRow.expected) * 100)}%` : num(inToday)} hint={todayRow && todayRow.expected > 0 ? `${inToday} of ${todayRow.expected} expected` : active.length ? "Not a working day" : "No employees yet"} icon={<UserCheck />} tone="green" href="/attendance" />
          <StatCard label="On leave today" value={num(leaveToday)} icon={<CalendarOff />} tone="blue" href="/leave?tab=team" />
          <StatCard label="Pending approvals" value={num(pendingTotal)} hint={pendingTotal ? "Need a decision" : "All caught up"} icon={<ClipboardCheck />} tone={pendingTotal ? "amber" : "gray"} />
          <StatCard label="Open positions" value={num(openings?._sum.openings ?? 0)} hint={`${openings?._count._all ?? 0} job opening${openings?._count._all === 1 ? "" : "s"}`} icon={<Briefcase />} tone="purple" href="/recruitment" />
          <StatCard label="Last payroll (net)" value={lastRun ? money(lastRun.totalNet, cur) : "—"} hint={lastRun ? `${monthName(lastRun.month)} ${lastRun.year} · ${humanize(lastRun.status)}` : "No payroll run yet"} icon={<Banknote />} href="/payroll" />
        </div>
      )}

      {/* ── My day ── */}
      {me && (
        <div className="mb-6 grid items-start gap-4 lg:grid-cols-3">
          <PunchCard />
          <Section title="My leave balance" actions={<More href="/leave">Apply</More>} padded={false}>
            {myBalances.length === 0 ? <MiniEmpty>No leave balances for {leaveYear} yet.</MiniEmpty> : (
              <ul className="space-y-3.5 p-5">
                {myBalances.map((b) => (
                  <li key={b.id}>
                    <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
                      <span className="flex min-w-0 items-center gap-2 font-medium text-ink"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: b.leaveType.color }} /><span className="truncate">{b.leaveType.name}</span></span>
                      <span className="shrink-0 text-muted"><span className="font-semibold text-ink tabular-nums">{num(b.available, 1)}</span>{b.total > 0 ? ` of ${num(b.total, 1)}` : ""} days left</span>
                    </div>
                    <Progress value={b.total > 0 ? (Math.max(0, b.available) / b.total) * 100 : 0} tone={b.available <= 0 ? "red" : "brand"} />
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="My requests" padded={false}>
            {myRequests.length === 0 ? <MiniEmpty>No recent leave, attendance, expense or loan requests.</MiniEmpty> : (
              <List>{myRequests.map((r) => <Row key={r.id} href={r.href} title={r.title} sub={r.sub} right={<StatusBadge status={r.status} />} />)}</List>
            )}
          </Section>
        </div>
      )}

      {/* ── Manager ── */}
      {manager && (
        <div className="mb-6 grid items-start gap-4 lg:grid-cols-3">
          <Section title="Awaiting your approval" className="lg:col-span-2">
            <div className="grid gap-2.5 sm:grid-cols-2">
              <ActionTile label="Team leave requests" count={pLeave} href="/leave?tab=team" />
              <ActionTile label="Attendance requests" count={pAttendance} href="/attendance?tab=requests" />
              <ActionTile label="Expense claims" count={pExpenses} href="/expenses?tab=approvals" />
              <ActionTile label="Reviews to give" count={reviewsToGive} href="/performance" />
            </div>
          </Section>
          <Section title="Team today" description={`${teamSize} ${teamSize === 1 ? "person" : "people"} in your reporting line`} actions={<More href="/attendance">Details</More>}>
            <div className="grid grid-cols-2 gap-2.5">
              {[["In", team.in, "text-brand-700"], ["Late", team.late, "text-amber-600"], ["Not in yet", team.notIn, "text-red-600"], ["On leave", team.leave, "text-sky-600"]].map(([label, value, tone]) => (
                <div key={label} className="rounded-lg bg-canvas px-3 py-2.5">
                  <div className={`text-xl font-semibold tabular-nums ${tone}`}>{value}</div>
                  <div className="text-xs text-muted">{label}</div>
                </div>
              ))}
            </div>
            {team.off > 0 && <p className="mt-3 text-xs text-muted">{team.off} off today (weekend or holiday).</p>}
          </Section>
        </div>
      )}

      {/* ── Admin analytics ── */}
      {admin && (
        <>
          <div className="mb-6 grid gap-4 lg:grid-cols-2">
            <Section title="Headcount trend" description="Last 12 months"><Chart type="line" data={trend} xKey="name" series={[{ key: "headcount", label: "Headcount" }]} /></Section>
            <Section title="Attendance" description="Last 14 days" actions={<More href="/reports/attendance">Report</More>}>
              <Chart type="stacked" data={series.map((d) => ({ name: d.name, present: d.present, late: d.late, absent: d.absent }))} xKey="name"
                series={[{ key: "present", label: "Present" }, { key: "late", label: "Late", color: "#f59e0b" }, { key: "absent", label: "Absent", color: "#ef4444" }]} />
            </Section>
            <Section title="Headcount by department" actions={<More href="/reports/headcount">Report</More>}><Chart type="bar" data={byDept} xKey="name" series={[{ key: "count", label: "Employees" }]} /></Section>
            <Section title="Payroll cost" description="Last 6 payroll runs" actions={<More href="/reports/payroll">Report</More>}>
              <Chart type="bar" data={[...runs].reverse().map((r) => ({ name: `${monthName(r.month).slice(0, 3)} ${String(r.year).slice(2)}`, net: round2(r.totalNet), cost: round2(r.totalEmployerCost) }))} xKey="name"
                series={[{ key: "net", label: "Net pay" }, { key: "cost", label: "Employer cost" }]} />
            </Section>
          </div>

          <div className="mb-6 grid items-start gap-4 lg:grid-cols-3">
            <Section title="Needs your action" description={pendingTotal + openTickets > 0 ? `${pendingTotal + openTickets} open item${pendingTotal + openTickets === 1 ? "" : "s"}` : "Nothing is waiting on you"}>
              <div className="grid gap-2.5">
                <ActionTile label="Leave requests" count={pLeave} href="/leave?tab=team" />
                <ActionTile label="Attendance requests" count={pAttendance} href="/attendance?tab=requests" />
                <ActionTile label="Expense claims" count={pExpenses} href="/expenses?tab=approvals" />
                <ActionTile label="Loan & advance requests" count={pLoans} href="/loans?tab=requests" />
                <ActionTile label="Separations" count={pSeparations} href="/offboarding?tab=separations" />
                <ActionTile label="Open helpdesk tickets" count={openTickets} href="/helpdesk" />
                {reviewsToGive > 0 && <ActionTile label="Reviews to give" count={reviewsToGive} href="/performance" />}
              </div>
            </Section>
            <div className="space-y-4">
              <Section title="Recent joiners" actions={<More href="/people" />} padded={false}>
                {joiners.length === 0 ? <MiniEmpty>No employees yet. Add your first employee to get started.</MiniEmpty> : (
                  <List>{joiners.map((p) => <Row key={p.id} href={`/people/${p.id}`} icon={<Avatar name={fullName(p)} src={avatar(p)} size={30} />} title={fullName(p)} sub={[p.designation?.title, p.department?.name].filter(Boolean).join(" · ") || "—"} right={fmtDate(p.joinDate)} />)}</List>
                )}
              </Section>
              <Section title="Probation & contract end" description="Next 30 days" padded={false}>
                {milestones.length === 0 ? <MiniEmpty>Nothing coming up in the next 30 days.</MiniEmpty> : (
                  <List>{milestones.map((m) => <Row key={m.p.id + m.kind} href={`/people/${m.p.id}`} icon={<Avatar name={fullName(m.p)} src={avatar(m.p)} size={30} />} title={fullName(m.p)} sub={m.kind} right={<Badge tone={diffDays(m.on, now) <= 7 ? "amber" : "gray"}>{fmtDate(m.on)}</Badge>} />)}</List>
                )}
              </Section>
            </div>
            <Section title="Recent activity" actions={<More href="/settings/audit">Audit log</More>} padded={false}>
              {activity.length === 0 ? <MiniEmpty>Changes made by your team will show up here.</MiniEmpty> : (
                <List>{activity.map((a) => <Row key={a.id} title={a.summary} sub={`${a.userName ?? "System"} · ${humanize(a.entity.replace(/([a-z])([A-Z])/g, "$1 $2"))}`} right={timeAgo(a.createdAt)} />)}</List>
              )}
            </Section>
          </div>
        </>
      )}

      {/* ── Everyone ── */}
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          {me && (
            <Section title="My open tasks" description={myTaskCount > myTasks.length ? `${myTaskCount} open` : undefined} actions={<More href="/onboarding" />} padded={false}>
              {myTasks.length === 0 ? <MiniEmpty>You have no open tasks.</MiniEmpty> : (
                <List>{myTasks.map((t) => (
                  <Row key={t.id} href="/onboarding" title={t.title} sub={`${humanize(t.type)} · ${fullName(t.employee)}`}
                    right={t.dueDate ? <Badge tone={t.dueDate < now ? "red" : diffDays(t.dueDate, now) <= 2 ? "amber" : "gray"}>{t.dueDate < now ? "Overdue" : dayLabel(t.dueDate, now)}</Badge> : undefined} />
                ))}</List>
              )}
            </Section>
          )}
          <Section title="Upcoming holidays" padded={false}>
            {holidays.length === 0 ? <MiniEmpty>No upcoming holidays on the calendar.</MiniEmpty> : (
              <List>{holidays.map((h) => (
                <Row key={h.id} title={h.name} sub={fmtDate(h.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} icon={<span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700"><CalendarCheck className="h-4 w-4" /></span>}
                  right={diffDays(h.date, now) === 0 ? "Today" : `in ${diffDays(h.date, now)} day${diffDays(h.date, now) === 1 ? "" : "s"}`} />
              ))}</List>
            )}
          </Section>
        </div>

        <div className="space-y-4">
          <LatestAnnouncements limit={3} />
          {(admin || me) && (
            <Section title="On leave today" description={admin ? "Whole company" : "Your department and team"} padded={false}>
              {onLeave.length === 0 ? <MiniEmpty>Nobody is on leave today.</MiniEmpty> : (
                <List>{onLeave.map((l) => (
                  <Row key={l.id} icon={<Avatar name={fullName(l.employee)} src={avatar(l.employee)} size={30} />} title={fullName(l.employee)} sub={lead ? `${l.leaveType.name}${l.isHalfDay ? " (half day)" : ""}` : l.employee.department?.name ?? "On leave"}
                    right={l.endDate > now ? `until ${fmtDate(l.endDate, { day: "numeric", month: "short" })}` : "back tomorrow"} />
                ))}</List>
              )}
            </Section>
          )}
        </div>

        <Section title="Birthdays & anniversaries" description="Next 14 days" padded={false}>
          {birthdays.length + anniversaries.length === 0 ? <MiniEmpty>No birthdays or work anniversaries in the next two weeks.</MiniEmpty> : (
            <List>
              {birthdays.map(({ p, on }) => <Row key={`b${p.id}`} icon={<span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-rose-50 text-rose-600"><Cake className="h-4 w-4" /></span>} title={fullName(p)} sub="Birthday" right={dayLabel(on, now)} />)}
              {anniversaries.map(({ p, on, years }) => <Row key={`a${p.id}`} icon={<span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700"><PartyPopper className="h-4 w-4" /></span>} title={fullName(p)} sub={`${years} year${years === 1 ? "" : "s"} at ${s.company.name}`} right={dayLabel(on, now)} />)}
            </List>
          )}
        </Section>
      </div>
    </>
  );
}
