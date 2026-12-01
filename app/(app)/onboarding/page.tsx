import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2, ClipboardList, ListChecks, Plus } from "lucide-react";
import { db } from "@/lib/db";
import { requireSession, type Session } from "@/lib/session";
import { getTeamIds, isAdmin } from "@/lib/permissions";
import { fmtDate, today } from "@/lib/dates";
import { fileUrl } from "@/lib/files";
import { fullName } from "@/lib/format";
import { Badge, Button, buttonClass, Card, EmptyState, PageHeader, Person, Progress, Section, Tabs } from "@/components/ui";
import { AddTaskModal, ApplyChecklistModal, TaskLine, type Option, type TaskRow } from "@/components/onboarding/TaskParts";

export const metadata = { title: "Onboarding & Tasks" };

type SP = Record<string, string | undefined>;
const taskInclude = { assignee: { select: { firstName: true, lastName: true } } };

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<SP> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const admin = isAdmin(s);
  const teamIds = admin ? [] : await getTeamIds(s);
  const manager = teamIds.length > 0;
  const tabs = [
    { key: "my", label: "My tasks" },
    ...(admin || manager ? [{ key: "onboarding", label: "Onboarding" }] : []),
    ...(admin ? [{ key: "offboarding", label: "Offboarding" }] : []),
  ];
  const tab = sp.tab ?? "my";
  if (!tabs.some((t) => t.key === tab)) redirect("/onboarding");
  const mineWhere = { companyId: s.companyId, OR: [...(s.employeeId ? [{ assigneeId: s.employeeId }] : []), ...(admin ? [{ assigneeId: null }] : [])] };
  const myPending = s.employeeId || admin ? await db.employeeTask.count({ where: { ...mineWhere, status: "PENDING" } }) : 0;

  return (
    <>
      <PageHeader title="Onboarding & Tasks" description="Checklists that make sure every joiner and leaver is looked after."
        actions={admin && <Link href="/settings/checklists" className={buttonClass("outline")}><ClipboardList className="h-4 w-4" />Checklist templates</Link>} />
      {tabs.length > 1 && <Tabs base="/onboarding" active={tab} tabs={tabs.map((t) => (t.key === "my" ? { ...t, count: myPending } : t))} />}
      {tab === "my" && <MyTasks s={s} admin={admin} where={mineWhere} />}
      {tab === "onboarding" && <Board s={s} admin={admin} teamIds={teamIds} type="ONBOARDING" showAll={sp.show === "all"} />}
      {tab === "offboarding" && admin && <Board s={s} admin={admin} teamIds={teamIds} type="OFFBOARDING" showAll={sp.show === "all"} />}
    </>
  );
}

// ───────────────────────────── My tasks ─────────────────────────────

async function MyTasks({ s, admin, where }: { s: Session; admin: boolean; where: { companyId: string; OR: object[] } }) {
  if (where.OR.length === 0) {
    return <Card><EmptyState icon={<ListChecks />} title="No tasks for this account" description="Your account is not linked to an employee profile, so no tasks can be assigned to you." /></Card>;
  }
  const now = today(s.company.timezone);
  const subject = { select: { id: true, firstName: true, lastName: true, code: true, avatarFileId: true, joinDate: true, designation: { select: { title: true } } } };
  const [pending, completed] = await Promise.all([
    db.employeeTask.findMany({ where: { ...where, status: "PENDING" }, orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }], include: { ...taskInclude, employee: subject } }),
    db.employeeTask.findMany({ where: { ...where, status: { not: "PENDING" } }, orderBy: { completedAt: "desc" }, take: 30, include: { ...taskInclude, employee: subject } }),
  ]);
  const groups = new Map<string, { employee: (typeof pending)[number]["employee"]; tasks: typeof pending }>();
  for (const t of pending) {
    const g = groups.get(t.employeeId) ?? { employee: t.employee, tasks: [] };
    g.tasks.push(t);
    groups.set(t.employeeId, g);
  }
  const overdue = pending.filter((t) => t.dueDate && t.dueDate < now).length;
  return (
    <div className="space-y-5">
      {pending.length === 0 ? (
        <Card><EmptyState icon={<CheckCircle2 />} title="You are all caught up" description={admin ? "No open tasks are assigned to you or waiting for HR." : "No open tasks are assigned to you."} /></Card>
      ) : (
        <>
          <p className="text-sm text-muted">
            {pending.length} open task{pending.length === 1 ? "" : "s"}{overdue > 0 && <> · <span className="font-medium text-red-600">{overdue} overdue</span></>}
            {admin && " · includes tasks waiting for the HR team"}
          </p>
          {[...groups.values()].map((g) => {
            const self = g.employee.id === s.employeeId;
            return (
              <Section key={g.employee.id} padded={false}
                title={<Person name={fullName(g.employee)} sub={`${g.employee.designation?.title ?? g.employee.code} · joined ${fmtDate(g.employee.joinDate)}`} src={fileUrl(g.employee.avatarFileId)} href={self ? "/me" : `/people/${g.employee.id}`} />}
                actions={<Badge tone={self ? "brand" : "gray"}>{self ? "Your own checklist" : `${g.tasks.length} task${g.tasks.length === 1 ? "" : "s"}`}</Badge>}>
                <ul className="divide-y divide-line">
                  {g.tasks.map((t) => <TaskLine key={t.id} task={t as TaskRow} now={now} canAct manage={false} />)}
                </ul>
              </Section>
            );
          })}
        </>
      )}
      {completed.length > 0 && (
        <Section title="Recently completed" description="The last 30 tasks you or the HR team closed" padded={false}>
          <ul className="divide-y divide-line">
            {completed.map((t) => <TaskLine key={t.id} task={t as TaskRow} now={now} canAct={false} manage={false} subjectLabel={fullName(t.employee)} />)}
          </ul>
        </Section>
      )}
    </div>
  );
}

// ───────────────────────────── Onboarding / offboarding boards ─────────────────────────────

async function Board({ s, admin, teamIds, type, showAll }: { s: Session; admin: boolean; teamIds: string[]; type: "ONBOARDING" | "OFFBOARDING"; showAll: boolean }) {
  const now = today(s.company.timezone);
  const on = type === "ONBOARDING";
  const scope = admin ? {} : { employeeId: { in: teamIds } };
  const [tasks, employees, templates, separations] = await Promise.all([
    db.employeeTask.findMany({
      where: { companyId: s.companyId, type, ...scope }, orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
      include: { ...taskInclude, employee: { select: { id: true, firstName: true, lastName: true, code: true, avatarFileId: true, joinDate: true, status: true, designation: { select: { title: true } } } } },
    }),
    db.employee.findMany({
      where: { companyId: s.companyId, status: { in: ["ACTIVE", "PROBATION", "NOTICE_PERIOD"] } }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      select: { id: true, firstName: true, lastName: true, code: true },
    }),
    db.checklistTemplate.findMany({ where: { companyId: s.companyId, type }, orderBy: [{ isDefault: "desc" }, { name: "asc" }], select: { id: true, name: true, isDefault: true } }),
    on ? [] : db.separation.findMany({ where: { companyId: s.companyId, status: "APPROVED" }, orderBy: { createdAt: "desc" }, select: { id: true, employeeId: true, lastWorkingDay: true } }),
  ]);
  const employeeOptions: Option[] = employees.map((e) => ({ id: e.id, label: `${fullName(e)} · ${e.code}` }));
  const subjects = admin ? employeeOptions : employeeOptions.filter((e) => teamIds.includes(e.id));
  const templateOptions = templates.map((t) => ({ id: t.id, label: t.name, isDefault: t.isDefault }));

  const map = new Map<string, { employee: (typeof tasks)[number]["employee"]; tasks: typeof tasks }>();
  for (const t of tasks) {
    const g = map.get(t.employeeId) ?? { employee: t.employee, tasks: [] };
    g.tasks.push(t);
    map.set(t.employeeId, g);
  }
  const all = [...map.values()].map((g) => {
    const open = g.tasks.filter((t) => t.status === "PENDING");
    return { ...g, open, closed: g.tasks.length - open.length, overdue: open.filter((t) => t.dueDate && t.dueDate < now).length };
  }).sort((a, b) => (b.open.length > 0 ? 1 : 0) - (a.open.length > 0 ? 1 : 0) || b.overdue - a.overdue || b.employee.joinDate.getTime() - a.employee.joinDate.getTime());
  const groups = showAll ? all : all.filter((g) => g.open.length > 0);
  const finished = all.length - all.filter((g) => g.open.length > 0).length;
  const tabKey = on ? "onboarding" : "offboarding";

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-lg border border-line bg-white p-1 text-[13px] font-medium">
          <Link href={`/onboarding?tab=${tabKey}`} className={!showAll ? "rounded-md bg-brand-50 px-3 py-1 text-brand-800" : "rounded-md px-3 py-1 text-muted hover:text-ink"}>In progress ({all.length - finished})</Link>
          <Link href={`/onboarding?tab=${tabKey}&show=all`} className={showAll ? "rounded-md bg-brand-50 px-3 py-1 text-brand-800" : "rounded-md px-3 py-1 text-muted hover:text-ink"}>All ({all.length})</Link>
        </div>
        <div className="flex flex-wrap gap-2">
          <ApplyChecklistModal type={type} subjects={subjects} templates={templateOptions} trigger={<Button variant="outline"><ClipboardList className="h-4 w-4" />Apply checklist</Button>} />
          <AddTaskModal type={type} subjects={subjects} employees={employeeOptions} trigger={<Button><Plus className="h-4 w-4" />Add task</Button>} />
        </div>
      </div>

      {groups.length === 0 ? (
        <Card><EmptyState icon={<ListChecks />}
          title={all.length === 0 ? `No ${on ? "onboarding" : "offboarding"} checklists yet` : `No ${on ? "onboarding" : "offboarding"} in progress`}
          description={on ? "New hires get the default onboarding checklist automatically. You can also apply a checklist or add a task by hand." : "The default offboarding checklist is applied when a separation is approved."} /></Card>
      ) : (
        <div className="space-y-4">
          {groups.map((g) => {
            const total = g.tasks.length;
            const pct = total ? Math.round((g.closed / total) * 100) : 0;
            const sep = separations.find((x) => x.employeeId === g.employee.id);
            const me: Option = { id: g.employee.id, label: fullName(g.employee) };
            return (
              <Card key={g.employee.id}>
                <details open={g.open.length > 0 && groups.length <= 6} className="group">
                  <summary className="flex flex-wrap items-center gap-x-5 gap-y-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
                    <div className="min-w-0 flex-1 basis-56">
                      <Person name={fullName(g.employee)} src={fileUrl(g.employee.avatarFileId)}
                        sub={`${g.employee.designation?.title ?? g.employee.code} · ${on ? `joined ${fmtDate(g.employee.joinDate)}` : sep ? `last day ${fmtDate(sep.lastWorkingDay)}` : `joined ${fmtDate(g.employee.joinDate)}`}`} />
                    </div>
                    <div className="w-full max-w-[260px] flex-1 basis-40">
                      <div className="mb-1 flex justify-between text-xs text-muted"><span>{g.closed} of {total} done</span><span className="tabular-nums">{pct}%</span></div>
                      <Progress value={pct} tone={g.overdue > 0 ? "amber" : "brand"} />
                    </div>
                    <div className="flex items-center gap-2">
                      {g.overdue > 0 && <Badge tone="red">{g.overdue} overdue</Badge>}
                      {g.open.length === 0 ? <Badge tone="green">Complete</Badge> : <Badge tone="amber">{g.open.length} pending</Badge>}
                      <span className="text-xs font-medium text-brand-700 group-open:hidden">Show tasks</span>
                      <span className="hidden text-xs font-medium text-brand-700 group-open:inline">Hide tasks</span>
                    </div>
                  </summary>
                  <div className="border-t border-line">
                    <ul className="divide-y divide-line">
                      {g.tasks.filter((t) => t.status === "PENDING").concat(g.tasks.filter((t) => t.status !== "PENDING")).map((t) => (
                        <TaskLine key={t.id} task={t as TaskRow} now={now} canAct manage employees={employeeOptions} />
                      ))}
                    </ul>
                    <div className="flex flex-wrap items-center gap-2 border-t border-line bg-canvas/50 px-5 py-3">
                      <AddTaskModal type={type} employee={me} employees={employeeOptions} trigger={<Button variant="outline" size="sm"><Plus className="h-3.5 w-3.5" />Add task</Button>} />
                      <ApplyChecklistModal type={type} employee={me} templates={templateOptions} trigger={<Button variant="outline" size="sm">Apply checklist</Button>} />
                      <Link href={`/people/${g.employee.id}`} className={buttonClass("ghost", "sm")}>Open profile</Link>
                      {sep && <Link href={`/offboarding/${sep.id}`} className={buttonClass("ghost", "sm")}>Separation details</Link>}
                    </div>
                  </div>
                </details>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
