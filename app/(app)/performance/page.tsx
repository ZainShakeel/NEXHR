import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { CheckCircle2, ClipboardCheck, ClipboardList, Flag, Plus, Target, TrendingUp, Users } from "lucide-react";
import { db } from "@/lib/db";
import { requireSession, type Session } from "@/lib/session";
import { getTeamIds, isAdmin } from "@/lib/permissions";
import { fmtDate, fmtDateTime, today } from "@/lib/dates";
import { fullName } from "@/lib/format";
import { weightedProgress, WORKING_STATUSES } from "@/lib/performance";
import {
  Button, EmptyState, Field, FilterBar, FormGrid, Input, LinkButton, PageHeader, Person, Progress, Section, StatCard, StatusBadge,
  Table, TBody, TD, TH, THead, TR, Tabs,
} from "@/components/ui";
import { ActionButton, ActionForm, AutoSubmitSelect, Modal } from "@/components/ui/client";
import { GoalCard, GoalFields, RatingDots } from "@/components/performance/parts";
import { deleteCycle, launchCycle, saveCycle, saveGoal } from "./actions";

export const metadata = { title: "Performance" };

type SP = Record<string, string | undefined>;

export default async function PerformancePage({ searchParams }: { searchParams: Promise<SP> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const admin = isAdmin(s);
  const me = s.employeeId;
  const teamIds = admin ? [] : await getTeamIds(s);
  const leadsTeam = admin || teamIds.length > 0;

  const giveWhere: Prisma.ReviewWhereInput = {
    companyId: s.companyId, status: "PENDING_MANAGER", cycle: { status: "ACTIVE" },
    OR: [...(me ? [{ reviewerId: me }] : []), ...(admin ? [{ reviewerId: null }] : [])],
    ...(me ? { NOT: { employeeId: me } } : {}),
  };
  const [selfPending, givePending, gaveAny] = await Promise.all([
    me ? db.review.count({ where: { companyId: s.companyId, employeeId: me, status: "PENDING_SELF", cycle: { status: "ACTIVE" } } }) : 0,
    db.review.count({ where: giveWhere }),
    me ? db.review.count({ where: { companyId: s.companyId, reviewerId: me } }) : 0,
  ]);

  const tabs = [
    ...(me ? [{ key: "goals", label: "My goals" }] : []),
    ...(leadsTeam ? [{ key: "team", label: "Team goals" }] : []),
    ...(me ? [{ key: "reviews", label: "My reviews", count: selfPending }] : []),
    ...(leadsTeam || gaveAny > 0 ? [{ key: "give", label: "Reviews to give", count: givePending }] : []),
    ...(admin ? [{ key: "cycles", label: "Cycles" }] : []),
  ];
  const tab = tabs.find((t) => t.key === sp.tab)?.key ?? tabs[0]?.key;

  return (
    <>
      <PageHeader title="Performance" description="Goals, self-assessments and review cycles." />
      {tabs.length > 0 && <Tabs base="/performance" active={tab ?? ""} tabs={tabs} />}
      {!tab && <Section><EmptyState icon={<Target />} title="Nothing to show yet" description="Your account is not linked to an employee profile, so there are no goals or reviews for you." /></Section>}
      {tab === "goals" && me && <MyGoals s={s} me={me} />}
      {tab === "team" && leadsTeam && <TeamGoals s={s} admin={admin} teamIds={teamIds} sp={sp} />}
      {tab === "reviews" && me && <MyReviews s={s} me={me} />}
      {tab === "give" && <ReviewsToGive s={s} where={giveWhere} />}
      {tab === "cycles" && admin && <Cycles s={s} />}
    </>
  );
}

// ───────────────────────── My goals ─────────────────────────

async function MyGoals({ s, me }: { s: Session; me: string }) {
  const now = today(s.company.timezone);
  const goals = await db.goal.findMany({ where: { companyId: s.companyId, employeeId: me }, orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }] });
  const live = goals.filter((g) => g.status !== "CANCELLED");
  const open = live.filter((g) => g.status !== "COMPLETED");
  const overall = weightedProgress(goals);
  const overdue = open.filter((g) => g.dueDate && g.dueDate < now).length;
  const sorted = [...open, ...live.filter((g) => g.status === "COMPLETED"), ...goals.filter((g) => g.status === "CANCELLED")];

  const addGoal = (
    <Modal trigger={<Button><Plus className="h-4 w-4" />Add goal</Button>} title="Add goal" description="Set a clear, measurable objective for yourself.">
      <ActionForm action={saveGoal} submitLabel="Add goal"><GoalFields /></ActionForm>
    </Modal>
  );
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Overall progress" value={`${overall}%`} hint={<span className="mt-1.5 block w-32"><Progress value={overall} /></span>} icon={<TrendingUp />} />
        <StatCard label="Open goals" value={open.length} hint="Not started or in progress" icon={<Target />} tone="blue" />
        <StatCard label="Completed" value={live.length - open.length} hint={`of ${live.length} goal${live.length === 1 ? "" : "s"}`} icon={<CheckCircle2 />} tone="green" />
        <StatCard label="Overdue" value={overdue} hint="Past the due date" icon={<Flag />} tone={overdue ? "red" : "gray"} />
      </div>
      <Section title="My goals" description="Overall progress is the average of your goals weighted by importance." actions={addGoal} padded={false}>
        {goals.length === 0 ? (
          <EmptyState icon={<Target />} title="No goals yet" description="Add your first goal to start tracking progress. Your manager can also assign goals to you." action={addGoal} />
        ) : (
          <div className="divide-y divide-line">{sorted.map((g) => <GoalCard key={g.id} goal={g} today={now} />)}</div>
        )}
      </Section>
    </div>
  );
}

// ───────────────────────── Team goals ─────────────────────────

async function TeamGoals({ s, admin, teamIds, sp }: { s: Session; admin: boolean; teamIds: string[]; sp: SP }) {
  const now = today(s.company.timezone);
  const departments = admin ? await db.department.findMany({ where: { companyId: s.companyId }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [];
  const dept = admin && departments.some((d) => d.id === sp.dept) ? sp.dept : undefined;
  const employees = await db.employee.findMany({
    where: {
      companyId: s.companyId, status: { in: [...WORKING_STATUSES] },
      ...(admin ? (dept ? { departmentId: dept } : {}) : { id: { in: teamIds } }),
    },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    select: { id: true, firstName: true, lastName: true, code: true, avatarFileId: true, designation: { select: { title: true } }, department: { select: { name: true } } },
  });
  const goals = await db.goal.findMany({
    where: { companyId: s.companyId, employeeId: { in: employees.map((e) => e.id) } },
    orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
  });
  const byEmp = new Map<string, typeof goals>();
  for (const g of goals) byEmp.set(g.employeeId, [...(byEmp.get(g.employeeId) ?? []), g]);
  const withGoals = employees.filter((e) => byEmp.has(e.id));
  const assignable = employees.map((e) => ({ id: e.id, name: `${fullName(e)} (${e.code})` }));

  const assign = employees.length > 0 && (
    <Modal trigger={<Button><Plus className="h-4 w-4" />Assign goal</Button>} title="Assign a goal" description="The team member is notified and can update progress themselves.">
      <ActionForm action={saveGoal} submitLabel="Assign goal"><GoalFields employees={assignable} /></ActionForm>
    </Modal>
  );
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        {admin ? (
          <FilterBar>
            <input type="hidden" name="tab" value="team" />
            <AutoSubmitSelect name="dept" defaultValue={dept ?? ""} aria-label="Department">
              <option value="">All departments</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </AutoSubmitSelect>
          </FilterBar>
        ) : <p className="text-sm text-muted">{employees.length} {employees.length === 1 ? "person" : "people"} in your reporting line</p>}
        <div className="mb-4">{assign}</div>
      </div>
      {employees.length === 0 ? (
        <Section><EmptyState icon={<Users />} title="No team members found" description={admin ? "There are no active employees in this department." : "Nobody reports to you at the moment."} /></Section>
      ) : withGoals.length === 0 ? (
        <Section><EmptyState icon={<Target />} title="No team goals yet" description="Assign a goal to a team member to get started." action={assign} /></Section>
      ) : (
        withGoals.map((e) => {
          const list = byEmp.get(e.id)!;
          const overall = weightedProgress(list);
          return (
            <Section key={e.id} padded={false}
              title={<Person name={fullName(e)} sub={[e.designation?.title, e.department?.name].filter(Boolean).join(" · ") || e.code} src={e.avatarFileId ? `/api/files/${e.avatarFileId}` : null} />}
              actions={<div className="flex items-center gap-2 text-sm"><span className="w-24"><Progress value={overall} /></span><span className="font-semibold tabular-nums text-ink">{overall}%</span><span className="text-muted">overall</span></div>}>
              <div className="divide-y divide-line">{list.map((g) => <GoalCard key={g.id} goal={g} today={now} />)}</div>
            </Section>
          );
        })
      )}
    </div>
  );
}

// ───────────────────────── My reviews ─────────────────────────

async function MyReviews({ s, me }: { s: Session; me: string }) {
  const reviews = await db.review.findMany({
    where: { companyId: s.companyId, employeeId: me, cycle: { status: { in: ["ACTIVE", "CLOSED"] } } },
    include: { cycle: true, reviewer: { select: { firstName: true, lastName: true } } },
    orderBy: { cycle: { periodEnd: "desc" } },
  });
  return (
    <Section title="My reviews" description="Complete your self-assessment first; your reviewer then adds their assessment." padded={false}>
      {reviews.length === 0 ? (
        <EmptyState icon={<ClipboardList />} title="No reviews yet" description="When HR launches a review cycle, your self-assessment will appear here." />
      ) : (
        <Table>
          <THead><TR><TH>Cycle</TH><TH>Period</TH><TH>Due</TH><TH>Reviewer</TH><TH>Status</TH><TH>Final rating</TH><TH /></TR></THead>
          <TBody>
            {reviews.map((r) => {
              const open = r.cycle.status === "ACTIVE";
              return (
                <TR key={r.id}>
                  <TD className="font-medium text-ink">{r.cycle.name}{!open && <span className="ml-2 text-xs font-normal text-muted">Closed</span>}</TD>
                  <TD className="whitespace-nowrap text-muted">{fmtDate(r.cycle.periodStart)} – {fmtDate(r.cycle.periodEnd)}</TD>
                  <TD className="whitespace-nowrap">{fmtDate(r.cycle.dueDate)}</TD>
                  <TD>{r.reviewer ? fullName(r.reviewer) : <span className="text-muted">HR</span>}</TD>
                  <TD><StatusBadge status={r.status} label={r.status === "PENDING_SELF" ? "Self-assessment due" : r.status === "PENDING_MANAGER" ? "With reviewer" : undefined} /></TD>
                  <TD><RatingDots value={r.status === "COMPLETED" ? r.finalRating : null} /></TD>
                  <TD className="text-right">
                    {r.status === "PENDING_SELF" && open
                      ? <LinkButton href={`/performance/reviews/${r.id}`} size="sm">Start self-assessment</LinkButton>
                      : <LinkButton href={`/performance/reviews/${r.id}`} size="sm" variant="outline">View</LinkButton>}
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
    </Section>
  );
}

// ───────────────────────── Reviews to give ─────────────────────────

async function ReviewsToGive({ s, where }: { s: Session; where: Prisma.ReviewWhereInput }) {
  const tz = s.company.timezone;
  const person = { select: { firstName: true, lastName: true, code: true, avatarFileId: true, designation: { select: { title: true } } } };
  const [pending, waiting, done] = await Promise.all([
    db.review.findMany({ where, include: { cycle: true, employee: person }, orderBy: [{ cycle: { dueDate: "asc" } }, { submittedAt: "asc" }] }),
    s.employeeId ? db.review.findMany({
      where: { companyId: s.companyId, reviewerId: s.employeeId, status: "PENDING_SELF", cycle: { status: "ACTIVE" } },
      include: { cycle: true, employee: person }, orderBy: { cycle: { dueDate: "asc" } },
    }) : [],
    s.employeeId ? db.review.findMany({
      where: { companyId: s.companyId, reviewerId: s.employeeId, status: "COMPLETED" },
      include: { cycle: true, employee: person }, orderBy: { completedAt: "desc" }, take: 20,
    }) : [],
  ]);
  const who = (e: (typeof pending)[number]["employee"]) => <Person name={fullName(e)} sub={e.designation?.title ?? e.code} src={e.avatarFileId ? `/api/files/${e.avatarFileId}` : null} />;
  return (
    <div className="space-y-5">
      <Section title="Waiting for your assessment" description="The final rating is the overall rating you give as the reviewer." padded={false}>
        {pending.length === 0 ? (
          <EmptyState icon={<ClipboardCheck />} title="No reviews waiting for you" description="Reviews appear here once a team member submits their self-assessment." />
        ) : (
          <Table>
            <THead><TR><TH>Employee</TH><TH>Cycle</TH><TH>Due</TH><TH>Self rating</TH><TH>Submitted</TH><TH /></TR></THead>
            <TBody>
              {pending.map((r) => (
                <TR key={r.id}>
                  <TD>{who(r.employee)}</TD>
                  <TD>{r.cycle.name}{!r.reviewerId && <span className="ml-2 text-xs text-muted">No reviewer assigned</span>}</TD>
                  <TD className="whitespace-nowrap">{fmtDate(r.cycle.dueDate)}</TD>
                  <TD><RatingDots value={r.selfRating} /></TD>
                  <TD className="whitespace-nowrap text-muted">{fmtDateTime(r.submittedAt, tz)}</TD>
                  <TD className="text-right"><LinkButton href={`/performance/reviews/${r.id}`} size="sm">Review</LinkButton></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Section>
      {waiting.length > 0 && (
        <Section title="Waiting for self-assessment" description="These team members have not submitted yet." padded={false}>
          <Table>
            <THead><TR><TH>Employee</TH><TH>Cycle</TH><TH>Due</TH><TH>Status</TH></TR></THead>
            <TBody>
              {waiting.map((r) => (
                <TR key={r.id}><TD>{who(r.employee)}</TD><TD>{r.cycle.name}</TD><TD className="whitespace-nowrap">{fmtDate(r.cycle.dueDate)}</TD><TD><StatusBadge status={r.status} label="Self-assessment due" /></TD></TR>
              ))}
            </TBody>
          </Table>
        </Section>
      )}
      {done.length > 0 && (
        <Section title="Completed by you" padded={false}>
          <Table>
            <THead><TR><TH>Employee</TH><TH>Cycle</TH><TH>Final rating</TH><TH>Completed</TH><TH /></TR></THead>
            <TBody>
              {done.map((r) => (
                <TR key={r.id}>
                  <TD>{who(r.employee)}</TD><TD>{r.cycle.name}</TD><TD><RatingDots value={r.finalRating} /></TD>
                  <TD className="whitespace-nowrap text-muted">{fmtDateTime(r.completedAt, tz)}</TD>
                  <TD className="text-right"><LinkButton href={`/performance/reviews/${r.id}`} size="sm" variant="outline">View</LinkButton></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Section>
      )}
    </div>
  );
}

// ───────────────────────── Cycles (admin) ─────────────────────────

async function Cycles({ s }: { s: Session }) {
  const [cycles, counts] = await Promise.all([
    db.reviewCycle.findMany({ where: { companyId: s.companyId }, orderBy: { periodEnd: "desc" } }),
    db.review.groupBy({ by: ["cycleId", "status"], where: { companyId: s.companyId }, _count: { _all: true } }),
  ]);
  const stat = (cycleId: string) => {
    const rows = counts.filter((c) => c.cycleId === cycleId);
    const total = rows.reduce((a, r) => a + r._count._all, 0);
    const done = rows.find((r) => r.status === "COMPLETED")?._count._all ?? 0;
    return { total, done, pct: total ? Math.round((done / total) * 100) : 0 };
  };
  const create = (
    <Modal trigger={<Button><Plus className="h-4 w-4" />New cycle</Button>} title="New review cycle" description="The cycle is saved as a draft. Launching it creates a review for every active employee.">
      <ActionForm action={saveCycle} submitLabel="Create draft">
        <Field label="Name" required><Input name="name" required maxLength={120} placeholder="e.g. Annual Review 2026" /></Field>
        <FormGrid>
          <Field label="Period start" required><Input type="date" name="periodStart" required /></Field>
          <Field label="Period end" required><Input type="date" name="periodEnd" required /></Field>
        </FormGrid>
        <Field label="Due date" required hint="Deadline for self-assessments and manager reviews."><Input type="date" name="dueDate" required /></Field>
      </ActionForm>
    </Modal>
  );
  return (
    <Section title="Review cycles" description="Draft a cycle, launch it to everyone, then track completion." actions={create} padded={false}>
      {cycles.length === 0 ? (
        <EmptyState icon={<ClipboardList />} title="No review cycles yet" description="Create your first cycle to collect self-assessments and manager reviews." action={create} />
      ) : (
        <Table>
          <THead><TR><TH>Cycle</TH><TH>Period</TH><TH>Due</TH><TH>Status</TH><TH>Completion</TH><TH /></TR></THead>
          <TBody>
            {cycles.map((c) => {
              const st = stat(c.id);
              return (
                <TR key={c.id}>
                  <TD><Link href={`/performance/cycles/${c.id}`} className="font-medium text-ink hover:text-brand-700">{c.name}</Link></TD>
                  <TD className="whitespace-nowrap text-muted">{fmtDate(c.periodStart)} – {fmtDate(c.periodEnd)}</TD>
                  <TD className="whitespace-nowrap">{fmtDate(c.dueDate)}</TD>
                  <TD><StatusBadge status={c.status} /></TD>
                  <TD>
                    {c.status === "DRAFT" ? <span className="text-muted">Not launched</span> : (
                      <div className="flex min-w-[150px] items-center gap-2"><span className="w-20"><Progress value={st.pct} /></span><span className="whitespace-nowrap text-[13px] text-muted">{st.done} / {st.total}</span></div>
                    )}
                  </TD>
                  <TD>
                    <div className="flex items-center justify-end gap-1">
                      {c.status === "DRAFT" && (
                        <>
                          <ActionButton action={launchCycle.bind(null, c.id)} variant="primary" confirm={`Launch "${c.name}"? A review is created for every active employee and everyone is notified.`}>Launch</ActionButton>
                          <ActionButton action={deleteCycle.bind(null, c.id)} variant="ghost" confirm="Delete this draft cycle?">Delete</ActionButton>
                        </>
                      )}
                      <LinkButton href={`/performance/cycles/${c.id}`} size="sm" variant="outline">Open</LinkButton>
                    </div>
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
    </Section>
  );
}
