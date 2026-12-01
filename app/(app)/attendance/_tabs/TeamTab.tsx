import { CalendarX, Clock, Palmtree, Timer, UserCheck, Users } from "lucide-react";
import { db } from "@/lib/db";
import type { Session } from "@/lib/session";
import { getDayMatrix, type DayInfo } from "@/lib/calendar";
import { fmtDate, fmtMinutes, fmtTime, today } from "@/lib/dates";
import { fullName } from "@/lib/format";
import { Badge, EmptyState, FilterBar, Person, Section, StatCard, Table, TBody, TD, TH, THead, TR, type Tone } from "@/components/ui";
import { AutoSubmitSelect } from "@/components/ui/client";
import { FALLBACK_SHIFT, getDefaultShift } from "@/lib/attendance/engine";
import { RequestsTable, type SP } from "./shared";

type Group = "IN" | "LEFT" | "NOT_IN" | "LEAVE" | "ABSENT" | "OFF";
const GROUP: Record<Group, { label: string; tone: Tone; order: number }> = {
  NOT_IN: { label: "Not yet in", tone: "gray", order: 0 },
  IN: { label: "In", tone: "green", order: 1 },
  LEFT: { label: "Checked out", tone: "brand", order: 2 },
  LEAVE: { label: "On leave", tone: "blue", order: 3 },
  ABSENT: { label: "Absent", tone: "red", order: 4 },
  OFF: { label: "Day off", tone: "purple", order: 5 },
};
function groupOf(d: DayInfo): Group {
  if (d.attendance?.checkIn) return d.attendance.checkOut ? "LEFT" : "IN";
  if (d.code === "P" || d.code === "L" || d.code === "HD") return "LEFT";
  if (d.code === "LV" || d.code === "UL") return "LEAVE";
  if (d.code === "A") return "ABSENT";
  if (d.code === "H" || d.code === "W") return "OFF";
  return d.isWorkingDay ? "NOT_IN" : "OFF";
}

/** Today's board + pending requests. `teamIds` is null for admins (whole company). */
export async function TeamTab({ s, sp, teamIds }: { s: Session; sp: SP; teamIds: string[] | null }) {
  const tz = s.company.timezone;
  const t = today(tz);
  const scope = teamIds ? { id: { in: teamIds } } : {};
  const [employees, pending, defaultShift] = await Promise.all([
    db.employee.findMany({
      where: { companyId: s.companyId, ...scope, status: { in: ["PROBATION", "ACTIVE", "NOTICE_PERIOD"] }, joinDate: { lte: t } },
      select: { id: true, firstName: true, lastName: true, code: true, department: { select: { name: true } }, designation: { select: { title: true } }, shift: { select: { name: true, startTime: true, endTime: true } } },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    }),
    db.attendanceRequest.findMany({
      where: { companyId: s.companyId, status: "PENDING", ...(teamIds ? { employeeId: { in: teamIds } } : {}) },
      include: { employee: { select: { id: true, firstName: true, lastName: true, code: true, department: { select: { name: true } } } } },
      orderBy: { createdAt: "asc" }, take: 100,
    }),
    getDefaultShift(s.companyId),
  ]);
  const matrix = employees.length ? await getDayMatrix(s.companyId, { from: t, to: t, employeeIds: employees.map((e) => e.id) }) : new Map<string, DayInfo[]>();

  const rows = employees.flatMap((e) => {
    const day = matrix.get(e.id)?.[0];
    return day ? [{ e, day, group: groupOf(day) }] : [];
  });
  const count = (g: Group) => rows.filter((r) => r.group === g).length;
  const late = rows.filter((r) => r.day.code === "L" || (r.day.attendance?.lateMinutes ?? 0) > 0).length;
  const show = sp.show && (sp.show in GROUP || sp.show === "LATE") ? sp.show : "";
  const visible = rows
    .filter((r) => !show || (show === "LATE" ? (r.day.attendance?.lateMinutes ?? 0) > 0 : r.group === show))
    .sort((a, b) => GROUP[a.group].order - GROUP[b.group].order);
  const fallbackShift = defaultShift ?? FALLBACK_SHIFT;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label={teamIds ? "Team" : "Employees"} value={rows.length} hint={fmtDate(t, { weekday: "long", day: "numeric", month: "short" })} icon={<Users />} />
        <StatCard label="Present" value={count("IN") + count("LEFT")} hint={`${count("IN")} in now`} icon={<UserCheck />} tone="green" />
        <StatCard label="Late" value={late} hint="arrived after grace" icon={<Timer />} tone="amber" />
        <StatCard label="Not yet in" value={count("NOT_IN")} hint="expected today" icon={<Clock />} tone="gray" />
        <StatCard label="On leave" value={count("LEAVE")} hint="approved leave" icon={<Palmtree />} tone="blue" />
        <StatCard label="Absent" value={count("ABSENT")} hint="marked absent" icon={<CalendarX />} tone="red" />
      </div>

      <Section title={`Pending requests${pending.length ? ` (${pending.length})` : ""}`} description="Missed punches, corrections and work-from-home requests waiting for a decision" padded={false}>
        {pending.length === 0
          ? <EmptyState title="Nothing to approve" description="New correction requests from your team will appear here." />
          : <RequestsTable rows={pending} tz={tz} mode="decide" />}
      </Section>

      <Section title="Today's board" description={fmtDate(t, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} padded={false}
        actions={
          <FilterBar>
            <input type="hidden" name="tab" value="team" />
            <AutoSubmitSelect name="show" defaultValue={show} aria-label="Filter">
              <option value="">Everyone</option>
              <option value="IN">In now</option>
              <option value="LATE">Late</option>
              <option value="NOT_IN">Not yet in</option>
              <option value="LEFT">Checked out</option>
              <option value="LEAVE">On leave</option>
              <option value="ABSENT">Absent</option>
              <option value="OFF">Day off</option>
            </AutoSubmitSelect>
          </FilterBar>
        }>
        {visible.length === 0 ? <EmptyState title={rows.length ? "No one matches this filter" : "No team members yet"} description={rows.length ? undefined : "People who report to you will show up here."} /> : (
          <Table>
            <THead><TR><TH>Employee</TH><TH>Status</TH><TH>Shift</TH><TH>In</TH><TH>Out</TH><TH>Late</TH><TH>Worked</TH><TH>Mode</TH></TR></THead>
            <TBody>
              {visible.map(({ e, day, group }) => {
                const a = day.attendance;
                const sh = e.shift ?? fallbackShift;
                return (
                  <TR key={e.id}>
                    <TD><Person name={fullName(e)} sub={[e.designation?.title, e.department?.name].filter(Boolean).join(" · ") || e.code} href={`/people/${e.id}`} /></TD>
                    <TD>
                      <Badge tone={GROUP[group].tone}>{GROUP[group].label}</Badge>
                      {a && a.lateMinutes > 0 && <Badge tone="amber" className="ml-1">Late</Badge>}
                      {group === "LEAVE" && day.leave && <div className="mt-0.5 text-xs text-muted">{day.leave.typeName}{day.leave.fraction === 0.5 ? " (half day)" : ""}</div>}
                      {group === "OFF" && day.holiday && <div className="mt-0.5 text-xs text-muted">{day.holiday}</div>}
                    </TD>
                    <TD className="whitespace-nowrap text-[13px] text-muted">{sh.name} · {sh.startTime} – {sh.endTime}</TD>
                    <TD className="whitespace-nowrap tabular-nums">{a?.checkIn ? fmtTime(a.checkIn, tz) : "—"}</TD>
                    <TD className="whitespace-nowrap tabular-nums">{a?.checkOut ? fmtTime(a.checkOut, tz) : "—"}</TD>
                    <TD className="whitespace-nowrap tabular-nums">{a?.lateMinutes ? <span className="text-amber-700">{fmtMinutes(a.lateMinutes)}</span> : "—"}</TD>
                    <TD className="whitespace-nowrap tabular-nums">{a?.checkOut ? fmtMinutes(a.workedMinutes) : "—"}</TD>
                    <TD className="whitespace-nowrap text-[13px] text-muted">{a?.checkIn ? (a.workMode === "REMOTE" ? "Remote" : "On-site") : "—"}</TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Section>
    </div>
  );
}
