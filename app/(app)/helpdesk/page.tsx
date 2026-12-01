import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { CheckCircle2, Inbox, LifeBuoy, Loader, Plus, Timer } from "lucide-react";
import { db } from "@/lib/db";
import { requireSession, type Session } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { dateOnly, timeAgo, today, zonedTime } from "@/lib/dates";
import { fullName } from "@/lib/format";
import {
  CATEGORY_LABEL, fmtDuration, PRIORITY_LABEL, STATUS_LABEL, TICKET_CATEGORIES, TICKET_PRIORITIES, TICKET_STATUSES, ticketRef,
} from "@/lib/helpdesk";
import {
  Badge, Button, EmptyState, Field, FilterBar, FormGrid, Input, LinkButton, PageHeader, Person, Section, Select, StatCard, StatusBadge,
  Table, TBody, TD, TH, THead, TR, Tabs, Textarea,
} from "@/components/ui";
import { ActionForm, AutoSubmitSelect, Modal } from "@/components/ui/client";
import { AssigneeProvider, AssignSelect, InlineSelect } from "@/components/helpdesk/controls";
import { Pager } from "@/components/helpdesk/Pager";
import { assignTicket, createTicket, setTicketPriority, setTicketStatus } from "./actions";

export const metadata = { title: "Helpdesk" };

type SP = Record<string, string | undefined>;
const PAGE_SIZE = 25;
const WORKING = ["ACTIVE", "PROBATION", "NOTICE_PERIOD"] as const;
const pick = (v: string | undefined, allowed: readonly string[]) => (v && allowed.includes(v) ? v : undefined);

export default async function HelpdeskPage({ searchParams }: { searchParams: Promise<SP> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const admin = isAdmin(s);
  const me = s.employeeId;

  const assignedOpen = me ? await db.ticket.count({ where: { companyId: s.companyId, assigneeId: me, status: { in: ["OPEN", "IN_PROGRESS"] } } }) : 0;
  const assignedAny = me && !assignedOpen ? await db.ticket.count({ where: { companyId: s.companyId, assigneeId: me } }) : assignedOpen;
  const tabs = [
    ...(admin ? [{ key: "all", label: "All tickets" }] : []),
    ...(me ? [{ key: "mine", label: "My tickets" }] : []),
    ...(me && assignedAny > 0 ? [{ key: "assigned", label: "Assigned to me", count: assignedOpen }] : []),
  ];
  const tab = tabs.find((t) => t.key === sp.tab)?.key ?? tabs[0]?.key;

  const newTicket = me && (
    <Modal trigger={<Button><Plus className="h-4 w-4" />New ticket</Button>} title="New ticket" description="Describe what you need and the right team will pick it up.">
      <ActionForm action={createTicket} submitLabel="Submit ticket">
        <FormGrid>
          <Field label="Category" required>
            <Select name="category" defaultValue="HR" required>{TICKET_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</Select>
          </Field>
          <Field label="Priority" required>
            <Select name="priority" defaultValue="MEDIUM" required>{TICKET_PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</Select>
          </Field>
        </FormGrid>
        <Field label="Subject" required><Input name="subject" required maxLength={200} placeholder="e.g. Payslip for March shows the wrong allowance" /></Field>
        <Field label="Description" required hint="Include dates, amounts or error messages that help us resolve this quickly.">
          <Textarea name="description" rows={5} required />
        </Field>
      </ActionForm>
    </Modal>
  );

  return (
    <>
      <PageHeader title="Helpdesk" description={admin ? "Employee requests for HR, payroll, IT and admin support." : "Raise a request and follow it until it is resolved."} actions={newTicket} />
      {tabs.length > 1 && <Tabs base="/helpdesk" active={tab ?? ""} tabs={tabs} />}
      {!tab && <Section><EmptyState icon={<LifeBuoy />} title="No helpdesk access" description="Your account is not linked to an employee profile, so you cannot raise tickets." /></Section>}
      {tab === "all" && admin && <Queue s={s} sp={sp} />}
      {tab === "mine" && me && <TicketList s={s} where={{ companyId: s.companyId, employeeId: me }} sp={sp} tab="mine" showRaiser={false}
        empty={<EmptyState icon={<LifeBuoy />} title="You have not raised any tickets" description="Need help with HR, payroll, IT or admin matters? Raise a ticket and track it here." action={newTicket} />} />}
      {tab === "assigned" && me && <TicketList s={s} where={{ companyId: s.companyId, assigneeId: me }} sp={sp} tab="assigned" showRaiser
        empty={<EmptyState icon={<Inbox />} title="Nothing assigned to you" />} />}
    </>
  );
}

const raiserSelect = { select: { firstName: true, lastName: true, code: true, avatarFileId: true } } as const;
const assigneeSelect = { select: { firstName: true, lastName: true } } as const;

/** "My tickets" / "Assigned to me": open tickets first, newest activity on top. */
async function TicketList({ s, where, sp, tab, showRaiser, empty }: { s: Session; where: Prisma.TicketWhereInput; sp: SP; tab: string; showRaiser: boolean; empty: React.ReactNode }) {
  const status = pick(sp.status, TICKET_STATUSES);
  const page = Math.max(1, Number(sp.page) || 1);
  const full: Prisma.TicketWhereInput = { ...where, ...(status ? { status } : {}) };
  const [total, any, tickets] = await Promise.all([
    db.ticket.count({ where: full }),
    db.ticket.count({ where }),
    db.ticket.findMany({
      where: full, include: { employee: raiserSelect, assignee: assigneeSelect, _count: { select: { comments: true } } },
      orderBy: { updatedAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
    }),
  ]);
  if (any === 0) return <Section>{empty}</Section>;
  return (
    <>
      <FilterBar>
        <input type="hidden" name="tab" value={tab} />
        <AutoSubmitSelect name="status" defaultValue={status ?? ""} aria-label="Status">
          <option value="">All statuses</option>
          {TICKET_STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
        </AutoSubmitSelect>
      </FilterBar>
      <Section padded={false}>
        {tickets.length === 0 ? <EmptyState icon={<Inbox />} title="No tickets match" description="Try a different status filter." /> : (
          <Table>
            <THead><TR><TH>Ticket</TH>{showRaiser && <TH>Raised by</TH>}<TH>Category</TH><TH>Priority</TH><TH>Status</TH>{!showRaiser && <TH>Handled by</TH>}<TH>Last update</TH></TR></THead>
            <TBody>
              {tickets.map((t) => (
                <TR key={t.id}>
                  <TD>
                    <Link href={`/helpdesk/${t.id}`} className="block min-w-[200px] hover:text-brand-700">
                      <span className="font-medium text-ink">{t.subject}</span>
                      <span className="block text-xs text-muted">{ticketRef(t.number)} · {t._count.comments} {t._count.comments === 1 ? "update" : "updates"}</span>
                    </Link>
                  </TD>
                  {showRaiser && <TD><Person name={fullName(t.employee)} sub={t.employee.code} src={t.employee.avatarFileId ? `/api/files/${t.employee.avatarFileId}` : null} size={28} /></TD>}
                  <TD><Badge>{CATEGORY_LABEL[t.category] ?? t.category}</Badge></TD>
                  <TD><StatusBadge status={t.priority} /></TD>
                  <TD><StatusBadge status={t.status} /></TD>
                  {!showRaiser && <TD>{t.assignee ? fullName(t.assignee) : <span className="text-muted">Not assigned yet</span>}</TD>}
                  <TD className="whitespace-nowrap text-muted">{timeAgo(t.updatedAt)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <Pager base="/helpdesk" page={page} pageSize={PAGE_SIZE} total={total} params={{ tab, status }} />
      </Section>
    </>
  );
}

/** Admin queue: stats, filters and inline triage controls. */
async function Queue({ s, sp }: { s: Session; sp: SP }) {
  const tz = s.company.timezone;
  const now = today(tz);
  const monthStart = zonedTime(dateOnly(now.getUTCFullYear(), now.getUTCMonth() + 1, 1), "00:00", tz);
  const status = pick(sp.status, TICKET_STATUSES);
  const category = pick(sp.category, TICKET_CATEGORIES);
  const priority = pick(sp.priority, TICKET_PRIORITIES);
  const q = (sp.q ?? "").trim();
  const page = Math.max(1, Number(sp.page) || 1);

  const [employees, openCount, progressCount, resolvedThisMonth, resolved] = await Promise.all([
    db.employee.findMany({ where: { companyId: s.companyId, status: { in: [...WORKING] } }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], select: { id: true, firstName: true, lastName: true } }),
    db.ticket.count({ where: { companyId: s.companyId, status: "OPEN" } }),
    db.ticket.count({ where: { companyId: s.companyId, status: "IN_PROGRESS" } }),
    db.ticket.count({ where: { companyId: s.companyId, resolvedAt: { gte: monthStart }, status: { in: ["RESOLVED", "CLOSED"] } } }),
    db.ticket.findMany({ where: { companyId: s.companyId, resolvedAt: { not: null }, status: { in: ["RESOLVED", "CLOSED"] } }, select: { createdAt: true, resolvedAt: true }, orderBy: { resolvedAt: "desc" }, take: 500 }),
  ]);
  const avgMs = resolved.length ? resolved.reduce((a, t) => a + (t.resolvedAt!.getTime() - t.createdAt.getTime()), 0) / resolved.length : null;
  const assignee = sp.assignee === "none" ? "none" : employees.some((e) => e.id === sp.assignee) ? sp.assignee : undefined;

  const where: Prisma.TicketWhereInput = {
    companyId: s.companyId,
    ...(status ? { status } : {}), ...(category ? { category } : {}), ...(priority ? { priority } : {}),
    ...(assignee === "none" ? { assigneeId: null } : assignee ? { assigneeId: assignee } : {}),
    ...(q ? {
      OR: [
        { subject: { contains: q, mode: "insensitive" } },
        { employee: { OR: [{ firstName: { contains: q, mode: "insensitive" } }, { lastName: { contains: q, mode: "insensitive" } }, { code: { contains: q, mode: "insensitive" } }] } },
        ...(/^#?\d+$/.test(q) ? [{ number: Number(q.replace("#", "")) }] : []),
      ],
    } : {}),
  };
  const [total, tickets] = await Promise.all([
    db.ticket.count({ where }),
    db.ticket.findMany({ where, include: { employee: raiserSelect, assignee: assigneeSelect }, orderBy: { updatedAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
  ]);
  const filtered = !!(status || category || priority || assignee || q);
  const statusOptions = TICKET_STATUSES.map((x) => ({ value: x, label: STATUS_LABEL[x] }));
  const priorityOptions = TICKET_PRIORITIES.map((x) => ({ value: x, label: PRIORITY_LABEL[x] }));

  return (
    <>
      <div className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Open" value={openCount} hint="Waiting to be picked up" icon={<Inbox />} tone="amber" href="/helpdesk?tab=all&status=OPEN" />
        <StatCard label="In progress" value={progressCount} hint="Being worked on" icon={<Loader />} tone="blue" href="/helpdesk?tab=all&status=IN_PROGRESS" />
        <StatCard label="Resolved this month" value={resolvedThisMonth} icon={<CheckCircle2 />} tone="green" />
        <StatCard label="Average resolution time" value={fmtDuration(avgMs)} hint={resolved.length ? `Across ${resolved.length} resolved ticket${resolved.length === 1 ? "" : "s"}` : "No resolved tickets yet"} icon={<Timer />} tone="purple" />
      </div>
      <FilterBar>
        <input type="hidden" name="tab" value="all" />
        <Input name="q" defaultValue={q} placeholder="Search subject, person or #number" className="w-full sm:w-64" aria-label="Search" />
        <AutoSubmitSelect name="status" defaultValue={status ?? ""} aria-label="Status">
          <option value="">All statuses</option>{TICKET_STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
        </AutoSubmitSelect>
        <AutoSubmitSelect name="category" defaultValue={category ?? ""} aria-label="Category">
          <option value="">All categories</option>{TICKET_CATEGORIES.map((x) => <option key={x} value={x}>{CATEGORY_LABEL[x]}</option>)}
        </AutoSubmitSelect>
        <AutoSubmitSelect name="priority" defaultValue={priority ?? ""} aria-label="Priority">
          <option value="">All priorities</option>{TICKET_PRIORITIES.map((x) => <option key={x} value={x}>{PRIORITY_LABEL[x]}</option>)}
        </AutoSubmitSelect>
        <AutoSubmitSelect name="assignee" defaultValue={assignee ?? ""} aria-label="Assignee" className="max-w-[12rem]">
          <option value="">Any assignee</option><option value="none">Unassigned</option>
          {employees.map((e) => <option key={e.id} value={e.id}>{fullName(e)}</option>)}
        </AutoSubmitSelect>
        <Button type="submit" variant="outline">Search</Button>
        {filtered && <LinkButton href="/helpdesk?tab=all" variant="ghost">Clear</LinkButton>}
      </FilterBar>
      <Section padded={false}>
        {tickets.length === 0 ? (
          <EmptyState icon={<Inbox />} title={filtered ? "No tickets match these filters" : "No tickets yet"} description={filtered ? "Change or clear the filters to see more." : "Tickets raised by employees will appear here."} />
        ) : (
          <AssigneeProvider employees={employees.map((e) => ({ value: e.id, label: fullName(e) }))}>
            <Table>
              <THead><TR><TH>Ticket</TH><TH>Raised by</TH><TH>Category</TH><TH>Priority</TH><TH>Status</TH><TH>Assignee</TH><TH>Last update</TH></TR></THead>
              <TBody>
                {tickets.map((t) => {
                  const closed = t.status === "CLOSED";
                  return (
                    <TR key={t.id}>
                      <TD>
                        <Link href={`/helpdesk/${t.id}`} className="block min-w-[200px] max-w-xs hover:text-brand-700">
                          <span className="block truncate font-medium text-ink">{t.subject}</span>
                          <span className="block text-xs text-muted">{ticketRef(t.number)}</span>
                        </Link>
                      </TD>
                      <TD><Person name={fullName(t.employee)} sub={t.employee.code} src={t.employee.avatarFileId ? `/api/files/${t.employee.avatarFileId}` : null} size={28} /></TD>
                      <TD><Badge>{CATEGORY_LABEL[t.category] ?? t.category}</Badge></TD>
                      <TD><InlineSelect action={setTicketPriority.bind(null, t.id)} value={t.priority} options={priorityOptions} label="Priority" disabled={closed} /></TD>
                      <TD><InlineSelect action={setTicketStatus.bind(null, t.id)} value={t.status} options={statusOptions} label="Status" /></TD>
                      <TD><AssignSelect action={assignTicket.bind(null, t.id)} value={t.assigneeId} currentName={t.assignee ? fullName(t.assignee) : null} disabled={closed} /></TD>
                      <TD className="whitespace-nowrap text-muted">{timeAgo(t.updatedAt)}</TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </AssigneeProvider>
        )}
        <Pager base="/helpdesk" page={page} pageSize={PAGE_SIZE} total={total} params={{ tab: "all", q, status, category, priority, assignee }} />
      </Section>
    </>
  );
}
