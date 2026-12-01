import { notFound } from "next/navigation";
import { Lock } from "lucide-react";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { fmtDateTime, timeAgo } from "@/lib/dates";
import { cn, fullName } from "@/lib/format";
import { CATEGORY_LABEL, fmtDuration, isSystemNote, PRIORITY_LABEL, STATUS_LABEL, TICKET_PRIORITIES, TICKET_STATUSES, ticketRef } from "@/lib/helpdesk";
import { Avatar, Badge, Card, DL, PageHeader, Person, Section, StatusBadge, Textarea } from "@/components/ui";
import { ActionButton, ActionForm } from "@/components/ui/client";
import { AssigneeProvider, AssignSelect, InlineSelect } from "@/components/helpdesk/controls";
import { addTicketComment, assignTicket, setTicketPriority, setTicketStatus } from "../actions";

export const metadata = { title: "Ticket" };

const STEPS = ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"] as const;

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireSession();
  const { id } = await params;
  const admin = isAdmin(s);
  const ticket = await db.ticket.findFirst({
    where: { id, companyId: s.companyId },
    include: {
      employee: { select: { id: true, userId: true, firstName: true, lastName: true, code: true, avatarFileId: true, designation: { select: { title: true } }, department: { select: { name: true } } } },
      assignee: { select: { firstName: true, lastName: true, avatarFileId: true } },
      comments: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!ticket) notFound();
  const isRaiser = !!s.employeeId && ticket.employeeId === s.employeeId;
  const isAssignee = !!s.employeeId && ticket.assigneeId === s.employeeId;
  if (!admin && !isRaiser && !isAssignee) notFound();

  const tz = s.company.timezone;
  const agent = admin || isAssignee;
  const closed = ticket.status === "CLOSED";
  const raiserName = fullName(ticket.employee);
  const stepIndex = STEPS.indexOf(ticket.status as (typeof STEPS)[number]);
  const employees = admin
    ? await db.employee.findMany({ where: { companyId: s.companyId, status: { in: ["ACTIVE", "PROBATION", "NOTICE_PERIOD"] } }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], select: { id: true, firstName: true, lastName: true } })
    : [];
  const back = isRaiser && !admin ? { href: "/helpdesk?tab=mine", label: "My tickets" } : admin ? { href: "/helpdesk?tab=all", label: "All tickets" } : { href: "/helpdesk?tab=assigned", label: "Assigned to me" };

  return (
    <>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-2"><span className="text-muted">{ticketRef(ticket.number)}</span>{ticket.subject}</span>}
        description={`Raised by ${raiserName} on ${fmtDateTime(ticket.createdAt, tz)}`}
        back={back}
        actions={
          <>
            {isRaiser && !agent && ticket.status === "RESOLVED" && (
              <>
                <ActionButton action={setTicketStatus.bind(null, ticket.id, "OPEN")} size="md" confirm="Reopen this ticket because the issue is not solved?">Reopen</ActionButton>
                <ActionButton action={setTicketStatus.bind(null, ticket.id, "CLOSED")} size="md" variant="primary">Confirm and close</ActionButton>
              </>
            )}
            {agent && ticket.status === "OPEN" && <ActionButton action={setTicketStatus.bind(null, ticket.id, "IN_PROGRESS")} size="md" variant="primary">Start working</ActionButton>}
            {agent && ticket.status === "IN_PROGRESS" && <ActionButton action={setTicketStatus.bind(null, ticket.id, "RESOLVED")} size="md" variant="primary">Mark resolved</ActionButton>}
            {agent && ticket.status === "RESOLVED" && <ActionButton action={setTicketStatus.bind(null, ticket.id, "CLOSED")} size="md">Close ticket</ActionButton>}
            {agent && closed && <ActionButton action={setTicketStatus.bind(null, ticket.id, "OPEN")} size="md" confirm="Reopen this closed ticket?">Reopen</ActionButton>}
          </>
        }
      />

      <div className="grid items-start gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card className="p-5">
            <ol className="flex items-center">
              {STEPS.map((st, i) => (
                <li key={st} className={cn("flex items-center", i < STEPS.length - 1 && "flex-1")}>
                  <span className="flex items-center gap-2">
                    <span className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold", i <= stepIndex ? "bg-brand-600 text-white" : "bg-slate-100 text-muted")}>{i + 1}</span>
                    <span className={cn("hidden text-[13px] sm:inline", i === stepIndex ? "font-semibold text-ink" : "text-muted")}>{STATUS_LABEL[st]}</span>
                  </span>
                  {i < STEPS.length - 1 && <span className={cn("mx-2 h-0.5 flex-1 rounded", i < stepIndex ? "bg-brand-500" : "bg-slate-100")} />}
                </li>
              ))}
            </ol>
            <p className="mt-2 text-[13px] font-medium text-ink sm:hidden">{STATUS_LABEL[ticket.status] ?? ticket.status}</p>
          </Card>

          <Section title="Conversation" padded={false}>
            <ul className="space-y-4 p-5">
              <li className="flex gap-3">
                <Avatar name={raiserName} src={ticket.employee.avatarFileId ? `/api/files/${ticket.employee.avatarFileId}` : null} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2 text-[13px]"><span className="font-semibold text-ink">{raiserName}</span><span className="text-muted">opened this ticket · {fmtDateTime(ticket.createdAt, tz)}</span></div>
                  <div className="mt-1.5 whitespace-pre-line break-words rounded-lg rounded-tl-sm bg-canvas px-3.5 py-2.5 text-sm text-ink">{ticket.description}</div>
                </div>
              </li>
              {ticket.comments.map((c) => {
                if (isSystemNote(c.body)) {
                  return (
                    <li key={c.id} className="flex items-center gap-3 text-[13px] text-muted">
                      <span className="h-px flex-1 bg-line" />
                      <span className="text-center"><span className="font-medium text-ink">{c.byName}</span> {c.body.charAt(0).toLowerCase() + c.body.slice(1).replace(/\.$/, "")} · {timeAgo(c.createdAt)}</span>
                      <span className="h-px flex-1 bg-line" />
                    </li>
                  );
                }
                const mine = c.byUserId === s.userId;
                const fromRaiser = !!c.byUserId && c.byUserId === ticket.employee.userId;
                return (
                  <li key={c.id} className={cn("flex gap-3", mine && "flex-row-reverse")}>
                    <Avatar name={c.byName} />
                    <div className={cn("min-w-0 max-w-[85%]", mine && "text-right")}>
                      <div className={cn("flex flex-wrap items-baseline gap-x-2 text-[13px]", mine && "justify-end")}>
                        <span className="font-semibold text-ink">{mine ? "You" : c.byName}</span>
                        {!fromRaiser && <Badge tone="brand">Support</Badge>}
                        <span className="text-muted">{fmtDateTime(c.createdAt, tz)}</span>
                      </div>
                      <div className={cn("mt-1.5 inline-block whitespace-pre-line break-words rounded-lg px-3.5 py-2.5 text-left text-sm text-ink", mine ? "rounded-tr-sm bg-brand-50" : "rounded-tl-sm bg-canvas")}>{c.body}</div>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="border-t border-line p-5">
              {closed ? (
                <div className="flex items-center gap-2 text-sm text-muted"><Lock className="h-4 w-4" />This ticket is closed. {agent ? "Reopen it to continue the conversation." : "Raise a new ticket if you still need help."}</div>
              ) : (
                <ActionForm action={addTicketComment} submitLabel="Send reply">
                  <input type="hidden" name="ticketId" value={ticket.id} />
                  <Textarea name="body" rows={3} required placeholder={agent && !isRaiser ? `Reply to ${ticket.employee.firstName}…` : "Write a reply…"} aria-label="Reply" />
                </ActionForm>
              )}
            </div>
          </Section>
        </div>

        <div className="space-y-5">
          <Section title="Details">
            <DL cols={1} items={[
              { label: "Status", value: agent
                ? <InlineSelect action={setTicketStatus.bind(null, ticket.id)} value={ticket.status} options={TICKET_STATUSES.map((x) => ({ value: x, label: STATUS_LABEL[x] }))} label="Status" className="mt-1 w-full max-w-none" />
                : <StatusBadge status={ticket.status} /> },
              { label: "Priority", value: admin
                ? <InlineSelect action={setTicketPriority.bind(null, ticket.id)} value={ticket.priority} options={TICKET_PRIORITIES.map((x) => ({ value: x, label: PRIORITY_LABEL[x] }))} label="Priority" className="mt-1 w-full max-w-none" disabled={closed} />
                : <StatusBadge status={ticket.priority} /> },
              { label: "Assigned to", value: admin
                ? <AssigneeProvider employees={employees.map((e) => ({ value: e.id, label: fullName(e) }))}>
                    <AssignSelect action={assignTicket.bind(null, ticket.id)} value={ticket.assigneeId} currentName={ticket.assignee ? fullName(ticket.assignee) : null} className="mt-1 w-full max-w-none" disabled={closed} />
                  </AssigneeProvider>
                : ticket.assignee ? fullName(ticket.assignee) : <span className="text-muted">Not assigned yet</span> },
              { label: "Category", value: CATEGORY_LABEL[ticket.category] ?? ticket.category },
              { label: "Created", value: fmtDateTime(ticket.createdAt, tz) },
              { label: "Last update", value: fmtDateTime(ticket.updatedAt, tz) },
              ...(ticket.resolvedAt ? [
                { label: "Resolved", value: fmtDateTime(ticket.resolvedAt, tz) },
                { label: "Resolution time", value: fmtDuration(ticket.resolvedAt.getTime() - ticket.createdAt.getTime()) },
              ] : []),
            ]} />
          </Section>
          <Section title="Raised by">
            <Person name={raiserName} sub={[ticket.employee.designation?.title, ticket.employee.department?.name].filter(Boolean).join(" · ") || ticket.employee.code}
              src={ticket.employee.avatarFileId ? `/api/files/${ticket.employee.avatarFileId}` : null} size={40} />
          </Section>
        </div>
      </div>
    </>
  );
}
