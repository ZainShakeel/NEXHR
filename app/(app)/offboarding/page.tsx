import Link from "next/link";
import type { Prisma, RequestStatus } from "@prisma/client";
import { DoorOpen, UserMinus } from "lucide-react";
import { db } from "@/lib/db";
import { requireSession, type Session } from "@/lib/session";
import { getTeamIds, isAdmin } from "@/lib/permissions";
import { addDays, dayOf, diffDays, fmtDate, today, ymd } from "@/lib/dates";
import { fileUrl } from "@/lib/files";
import { fullName, humanize } from "@/lib/format";
import { Badge, Button, buttonClass, Card, Checkbox, DL, EmptyState, Field, FilterBar, FormGrid, Input, PageHeader, Person, Section, Select, StatusBadge, Table, TBody, TD, TH, THead, TR, Tabs, Textarea } from "@/components/ui";
import { ActionButton, ActionForm, AutoSubmitSelect, Modal } from "@/components/ui/client";
import { initiateSeparation, submitResignation, withdrawResignation } from "./actions";

export const metadata = { title: "Offboarding" };

type SP = Record<string, string | undefined>;
const STATUSES: RequestStatus[] = ["PENDING", "APPROVED", "REJECTED", "CANCELLED"];
const TYPES = ["RESIGNATION", "TERMINATION", "CONTRACT_END", "RETIREMENT"];

export default async function OffboardingPage({ searchParams }: { searchParams: Promise<SP> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const admin = isAdmin(s);
  const teamIds = admin ? [] : await getTeamIds(s);
  const canSeeList = admin || teamIds.length > 0;
  const tabs = [
    ...(s.employeeId ? [{ key: "mine", label: "My resignation" }] : []),
    ...(canSeeList ? [{ key: "separations", label: admin ? "Separations" : "Team separations" }] : []),
  ];
  const fallback = admin ? "separations" : tabs[0]?.key ?? "none";
  const tab = tabs.some((t) => t.key === sp.tab) ? sp.tab! : fallback;
  const pending = canSeeList ? await db.separation.count({ where: { companyId: s.companyId, status: "PENDING", ...(admin ? {} : { employeeId: { in: teamIds } }) } }) : 0;
  const employees = admin ? await db.employee.findMany({
    where: { companyId: s.companyId, status: { in: ["ACTIVE", "PROBATION", "NOTICE_PERIOD"] } }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    select: { id: true, firstName: true, lastName: true, code: true },
  }) : [];
  const now = today(s.company.timezone);

  return (
    <>
      <PageHeader title="Offboarding" description="Resignations, separations, exit checklists and final settlements."
        actions={admin && (
          <Modal trigger={<Button><UserMinus className="h-4 w-4" />Initiate separation</Button>} title="Initiate separation" description="Record a termination, contract end, retirement or a resignation received outside the system." size="lg">
            <ActionForm action={initiateSeparation} submitLabel="Save separation">
              <FormGrid cols={2}>
                <Field label="Employee" required>
                  <Select name="employeeId" required defaultValue=""><option value="" disabled>Select an employee…</option>{employees.map((e) => <option key={e.id} value={e.id}>{fullName(e)} · {e.code}</option>)}</Select>
                </Field>
                <Field label="Type" required><Select name="type" defaultValue="TERMINATION">{TYPES.map((t) => <option key={t} value={t}>{humanize(t)}</option>)}</Select></Field>
                <Field label="Notice date" required hint="The day notice was given"><Input name="noticeDate" type="date" required defaultValue={ymd(now)} /></Field>
                <Field label="Last working day" required><Input name="lastWorkingDay" type="date" required defaultValue={ymd(now)} /></Field>
              </FormGrid>
              <Field label="Reason"><Textarea name="reason" rows={3} maxLength={2000} /></Field>
              <Checkbox name="approveNow" defaultChecked label="Approve immediately (starts the notice period and creates offboarding tasks)" />
            </ActionForm>
          </Modal>
        )} />
      {tabs.length > 1 && <Tabs base="/offboarding" active={tab} tabs={tabs.map((t) => (t.key === "separations" ? { ...t, count: pending } : t))} />}
      {tab === "mine" && <Mine s={s} />}
      {tab === "separations" && <Separations s={s} sp={sp} admin={admin} teamIds={teamIds} />}
      {tab === "none" && <Card><EmptyState icon={<DoorOpen />} title="Nothing to show" description="Your account is not linked to an employee profile." /></Card>}
    </>
  );
}

// ───────────────────────────── My resignation ─────────────────────────────

async function Mine({ s }: { s: Session }) {
  const employeeId = s.employeeId!;
  const [emp, settings, list] = await Promise.all([
    db.employee.findFirst({ where: { id: employeeId, companyId: s.companyId }, select: { status: true, firstName: true } }),
    db.companySettings.findUnique({ where: { companyId: s.companyId }, select: { noticePeriodDays: true } }),
    db.separation.findMany({ where: { companyId: s.companyId, employeeId }, orderBy: { createdAt: "desc" } }),
  ]);
  const tz = s.company.timezone;
  const now = today(tz);
  const notice = settings?.noticePeriodDays ?? 30;
  const open = list.find((x) => !x.completed && (x.status === "PENDING" || x.status === "APPROVED"));
  const history = list.filter((x) => x !== open);
  const canResign = !open && emp != null && ["ACTIVE", "PROBATION"].includes(emp.status);
  const [taskTotal, taskOpen] = open?.status === "APPROVED" ? await Promise.all([
    db.employeeTask.count({ where: { companyId: s.companyId, employeeId, type: "OFFBOARDING" } }),
    db.employeeTask.count({ where: { companyId: s.companyId, employeeId, type: "OFFBOARDING", status: "PENDING" } }),
  ]) : [0, 0];

  return (
    <div className="max-w-3xl space-y-5">
      {open && (
        <Section title={open.status === "PENDING" ? "Your resignation is waiting for approval" : `Your ${humanize(open.type).toLowerCase()} has been approved`}
          actions={<StatusBadge status={open.status} />}>
          <DL cols={3} items={[
            { label: "Type", value: humanize(open.type) },
            { label: "Notice date", value: fmtDate(open.noticeDate) },
            { label: "Last working day", value: fmtDate(open.lastWorkingDay) },
            { label: "Submitted", value: fmtDate(dayOf(open.createdAt, tz)) },
            { label: "Decided by", value: open.decidedByName },
            { label: "Days remaining", value: open.status === "APPROVED" ? Math.max(0, diffDays(open.lastWorkingDay, now)) : null },
          ]} />
          {open.reason && <p className="mt-4 whitespace-pre-line rounded-lg bg-canvas px-3 py-2 text-sm text-ink">{open.reason}</p>}
          {open.decisionNote && <p className="mt-3 text-sm text-muted">Note from HR: {open.decisionNote}</p>}
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
            {open.status === "PENDING" && <ActionButton action={withdrawResignation.bind(null, open.id)} confirm="Withdraw your resignation?" variant="outline">Withdraw resignation</ActionButton>}
            {open.status === "APPROVED" && taskTotal > 0 && <Link href="/onboarding" className={buttonClass("secondary", "sm")}>{taskOpen > 0 ? `Offboarding tasks (${taskOpen} open)` : "Offboarding tasks complete"}</Link>}
            <Link href={`/offboarding/${open.id}`} className={buttonClass("ghost", "sm")}>View details</Link>
            {open.status === "APPROVED" && <span className="text-xs text-muted">To change or cancel an approved separation, please contact HR.</span>}
          </div>
        </Section>
      )}

      {canResign && (
        <Section title="Submit a resignation" description={`The standard notice period is ${notice} day${notice === 1 ? "" : "s"}. Your manager and HR are notified immediately.`}>
          <ActionForm action={submitResignation} submitLabel="Submit resignation" submitVariant="danger">
            <FormGrid cols={2}>
              <Field label="Notice date"><Input value={fmtDate(now)} disabled readOnly /></Field>
              <Field label="Proposed last working day" required hint={`Defaults to today + ${notice} days. A shorter notice may be recovered in your final settlement.`}>
                <Input name="lastWorkingDay" type="date" required min={ymd(now)} defaultValue={ymd(addDays(now, notice))} />
              </Field>
            </FormGrid>
            <Field label="Reason for leaving" required><Textarea name="reason" rows={4} required maxLength={2000} placeholder="Please share why you have decided to leave." /></Field>
          </ActionForm>
        </Section>
      )}

      {!open && !canResign && (
        <Card><EmptyState icon={<DoorOpen />} title="No resignation can be submitted" description={emp ? `Your current status is ${humanize(emp.status).toLowerCase()}.` : "Your employee profile was not found."} /></Card>
      )}

      {history.length > 0 && (
        <Section title="History" padded={false}>
          <Table>
            <THead><TR><TH>Submitted</TH><TH>Type</TH><TH>Last working day</TH><TH>Status</TH><TH>Note</TH></TR></THead>
            <TBody>
              {history.map((x) => (
                <TR key={x.id}>
                  <TD className="whitespace-nowrap">{fmtDate(dayOf(x.createdAt, tz))}</TD>
                  <TD>{humanize(x.type)}</TD>
                  <TD className="whitespace-nowrap">{fmtDate(x.lastWorkingDay)}</TD>
                  <TD>{x.completed ? <Badge tone="gray">Exit completed</Badge> : <StatusBadge status={x.status} />}</TD>
                  <TD className="max-w-xs text-muted">{x.decisionNote ?? "—"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Section>
      )}
    </div>
  );
}

// ───────────────────────────── Separations ─────────────────────────────

async function Separations({ s, sp, admin, teamIds }: { s: Session; sp: SP; admin: boolean; teamIds: string[] }) {
  const status = STATUSES.includes(sp.status as RequestStatus) ? (sp.status as RequestStatus) : undefined;
  const completed = sp.status === "COMPLETED";
  const where: Prisma.SeparationWhereInput = {
    companyId: s.companyId, ...(admin ? {} : { employeeId: { in: teamIds } }),
    ...(completed ? { completed: true } : status ? { status, ...(status === "APPROVED" ? { completed: false } : {}) } : {}),
  };
  const rows = await db.separation.findMany({
    where, orderBy: [{ createdAt: "desc" }], take: 200,
    include: { employee: { select: { id: true, firstName: true, lastName: true, code: true, avatarFileId: true, designation: { select: { title: true } }, department: { select: { name: true } } } } },
  });
  const now = today(s.company.timezone);
  return (
    <>
      <FilterBar>
        <input type="hidden" name="tab" value="separations" />
        <AutoSubmitSelect name="status" defaultValue={completed ? "COMPLETED" : status ?? ""} aria-label="Status">
          <option value="">All statuses</option>
          <option value="PENDING">Pending approval</option>
          <option value="APPROVED">Approved — serving notice</option>
          <option value="COMPLETED">Exit completed</option>
          <option value="REJECTED">Rejected</option>
          <option value="CANCELLED">Cancelled / withdrawn</option>
        </AutoSubmitSelect>
      </FilterBar>
      <Section padded={false}>
        {rows.length === 0 ? (
          <EmptyState icon={<DoorOpen />} title={status || completed ? "No separations with this status" : "No separations yet"} description={admin ? "Resignations submitted by employees and separations you initiate appear here." : "Separations of people in your team appear here."} />
        ) : (
          <Table>
            <THead><TR><TH>Employee</TH><TH>Type</TH><TH>Notice date</TH><TH>Last working day</TH><TH>Status</TH><TH>Settlement</TH><TH /></TR></THead>
            <TBody>
              {rows.map((x) => {
                const left = diffDays(x.lastWorkingDay, now);
                return (
                  <TR key={x.id}>
                    <TD><Person name={fullName(x.employee)} sub={[x.employee.designation?.title, x.employee.department?.name].filter(Boolean).join(" · ") || x.employee.code} src={fileUrl(x.employee.avatarFileId)} href={`/offboarding/${x.id}`} /></TD>
                    <TD>{humanize(x.type)}</TD>
                    <TD className="whitespace-nowrap">{fmtDate(x.noticeDate)}</TD>
                    <TD className="whitespace-nowrap">
                      {fmtDate(x.lastWorkingDay)}
                      {x.status === "APPROVED" && !x.completed && <div className={left < 0 ? "text-xs font-medium text-red-600" : "text-xs text-muted"}>{left > 0 ? `in ${left} day${left === 1 ? "" : "s"}` : left === 0 ? "today" : `${-left} day${left === -1 ? "" : "s"} ago — exit not completed`}</div>}
                    </TD>
                    <TD>{x.completed ? <Badge tone="gray">Exit completed</Badge> : <StatusBadge status={x.status} />}</TD>
                    <TD>{x.settledAt ? <Badge tone="green">Finalized</Badge> : x.status === "APPROVED" ? <Badge tone="amber">Pending</Badge> : <span className="text-muted">—</span>}</TD>
                    <TD className="text-right"><Link href={`/offboarding/${x.id}`} className={buttonClass(x.status === "PENDING" && admin ? "secondary" : "outline", "sm")}>{x.status === "PENDING" && admin ? "Review" : "View"}</Link></TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Section>
    </>
  );
}
