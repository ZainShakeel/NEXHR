"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { act, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { requireSession, type Session } from "@/lib/session";
import { assertAdmin, isAdmin, myEmployeeId } from "@/lib/permissions";
import { audit, notifyAdmins, notifyEmployees } from "@/lib/notify";
import { fullName } from "@/lib/format";
import { CATEGORY_LABEL, PRIORITY_LABEL, STATUS_LABEL, TICKET_CATEGORIES, TICKET_PRIORITIES, TICKET_STATUSES, ticketRef } from "@/lib/helpdesk";

type Note = { title: string; body?: string; link?: string; type?: "INFO" | "SUCCESS" | "WARNING" | "ACTION" };
type TicketParties = { id: string; companyId: string; employeeId: string; assigneeId: string | null };

function oneOf<T extends string>(value: string, allowed: readonly T[], label: string): T {
  if (!(allowed as readonly string[]).includes(value)) throw new UserError(`Please choose a valid ${label}.`);
  return value as T;
}
function refresh(id?: string) {
  revalidatePath("/helpdesk");
  if (id) revalidatePath(`/helpdesk/${id}`);
}
/** Loads a ticket of the session's company and works out what the user may do with it. */
async function loadTicket(s: Session, id: string) {
  const ticket = await db.ticket.findFirst({ where: { id, companyId: s.companyId } });
  if (!ticket) throw new UserError("Ticket not found.");
  const admin = isAdmin(s);
  const raiser = !!s.employeeId && ticket.employeeId === s.employeeId;
  const assignee = !!s.employeeId && ticket.assigneeId === s.employeeId;
  if (!admin && !raiser && !assignee) throw new UserError("You do not have access to this ticket.");
  return { ticket, admin, raiser, assignee, agent: admin || assignee };
}
/** Notifies everyone involved in the ticket except the person who acted. Unassigned tickets go to the admins. */
async function notifyOthers(s: Session, t: TicketParties, note: Note) {
  const n = { ...note, link: `/helpdesk/${t.id}` };
  const others = [t.employeeId, t.assigneeId].filter((id): id is string => !!id && id !== s.employeeId);
  await notifyEmployees(others, n);
  if (!t.assigneeId && !isAdmin(s)) await notifyAdmins(t.companyId, n, s.userId);
}

export async function createTicket(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const employeeId = myEmployeeId(s);
    const category = oneOf(str(fd, "category") || "HR", TICKET_CATEGORIES, "category");
    const priority = oneOf(str(fd, "priority") || "MEDIUM", TICKET_PRIORITIES, "priority");
    const subject = reqStr(fd, "subject", "Subject").slice(0, 200);
    const description = reqStr(fd, "description", "Description");

    let ticket: { id: string; number: number } | null = null;
    for (let attempt = 0; attempt < 6 && !ticket; attempt++) {
      try {
        ticket = await db.$transaction(async (tx) => {
          const max = await tx.ticket.aggregate({ where: { companyId: s.companyId }, _max: { number: true } });
          return tx.ticket.create({
            data: { companyId: s.companyId, number: (max._max.number ?? 0) + 1, employeeId, category, priority, subject, description },
            select: { id: true, number: true },
          });
        });
      } catch (e) {
        if ((e as { code?: string })?.code !== "P2002") throw e; // someone else took the number: try the next one
      }
    }
    if (!ticket) throw new UserError("We could not create your ticket right now. Please try again.");

    await notifyAdmins(s.companyId, {
      title: `New ${CATEGORY_LABEL[category]} ticket ${ticketRef(ticket.number)}`, body: `${s.name}: ${subject} (${PRIORITY_LABEL[priority]} priority)`,
      link: `/helpdesk/${ticket.id}`, type: priority === "URGENT" || priority === "HIGH" ? "WARNING" : "ACTION",
    }, s.userId);
    refresh();
    return { message: `Ticket ${ticketRef(ticket.number)} created`, data: { id: ticket.id } };
  });
}

export async function addTicketComment(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const { ticket, raiser } = await loadTicket(s, str(fd, "ticketId"));
    if (ticket.status === "CLOSED") throw new UserError("This ticket is closed. Raise a new ticket if you still need help.");
    const body = reqStr(fd, "body", "Reply");
    await db.$transaction([
      db.ticketComment.create({ data: { ticketId: ticket.id, body, byName: s.name, byUserId: s.userId } }),
      db.ticket.update({ where: { id: ticket.id }, data: { updatedAt: new Date() } }),
    ]);
    await notifyOthers(s, ticket, {
      title: `New reply on ticket ${ticketRef(ticket.number)}`, body: `${s.name}: ${body.length > 140 ? `${body.slice(0, 140)}…` : body}`, type: raiser ? "ACTION" : "INFO",
    });
    refresh(ticket.id);
    return "Reply sent";
  });
}

export async function setTicketStatus(id: string, next: string): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const { ticket, agent, raiser } = await loadTicket(s, id);
    const status = oneOf(next, TICKET_STATUSES, "status");
    if (status === ticket.status) throw new UserError(`This ticket is already ${STATUS_LABEL[status].toLowerCase()}.`);
    if (!agent) {
      const allowed = raiser && ticket.status === "RESOLVED" && (status === "OPEN" || status === "CLOSED");
      if (!allowed) throw new UserError("You can reopen or close your ticket once it has been resolved. Add a reply if you need anything else.");
    }
    const done = status === "RESOLVED" || status === "CLOSED";
    const resolvedAt = done ? ticket.resolvedAt ?? new Date() : null;
    const reopened = (ticket.status === "RESOLVED" || ticket.status === "CLOSED") && !done;
    await db.$transaction([
      db.ticket.update({ where: { id: ticket.id }, data: { status, resolvedAt } }),
      db.ticketComment.create({
        data: { ticketId: ticket.id, byName: s.name, byUserId: s.userId, body: reopened ? "Reopened the ticket." : `Changed status to ${STATUS_LABEL[status]}.` },
      }),
    ]);
    await notifyOthers(s, ticket, {
      title: reopened ? `Ticket ${ticketRef(ticket.number)} was reopened` : `Ticket ${ticketRef(ticket.number)} is now ${STATUS_LABEL[status].toLowerCase()}`,
      body: `${ticket.subject} — updated by ${s.name}`,
      type: status === "RESOLVED" ? "SUCCESS" : reopened ? "ACTION" : "INFO",
    });
    if (agent && isAdmin(s)) await audit(s, "UPDATE", "Ticket", ticket.id, `Ticket ${ticketRef(ticket.number)} status ${ticket.status} → ${status}`);
    refresh(ticket.id);
    return reopened ? "Ticket reopened" : `Ticket marked ${STATUS_LABEL[status].toLowerCase()}`;
  });
}

/** `to` is an employee id, or "" to remove the assignee. */
export async function assignTicket(id: string, to: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const ticket = await db.ticket.findFirst({ where: { id, companyId: s.companyId } });
    if (!ticket) throw new UserError("Ticket not found.");
    if (ticket.status === "CLOSED") throw new UserError("A closed ticket cannot be reassigned.");
    const assigneeId = (typeof to === "string" && to.trim()) || null;
    if (assigneeId === ticket.assigneeId) throw new UserError(assigneeId ? "The ticket is already assigned to this person." : "The ticket is already unassigned.");
    let name = "nobody";
    if (assigneeId) {
      const emp = await db.employee.findFirst({ where: { id: assigneeId, companyId: s.companyId }, select: { firstName: true, lastName: true } });
      if (!emp) throw new UserError("Employee not found.");
      name = fullName(emp);
    }
    const startWork = !!assigneeId && ticket.status === "OPEN";
    await db.$transaction([
      db.ticket.update({ where: { id: ticket.id }, data: { assigneeId, ...(startWork ? { status: "IN_PROGRESS" } : {}) } }),
      db.ticketComment.create({ data: { ticketId: ticket.id, byName: s.name, byUserId: s.userId, body: assigneeId ? `Assigned the ticket to ${name}.` : "Removed the assignee." } }),
    ]);
    if (assigneeId && assigneeId !== s.employeeId) {
      await notifyEmployees([assigneeId], {
        title: `Ticket ${ticketRef(ticket.number)} assigned to you`, body: `${ticket.subject} (${PRIORITY_LABEL[ticket.priority] ?? ticket.priority} priority)`, link: `/helpdesk/${ticket.id}`, type: "ACTION",
      });
    }
    if (assigneeId && ticket.employeeId !== s.employeeId && ticket.employeeId !== assigneeId) {
      await notifyEmployees([ticket.employeeId], { title: `Ticket ${ticketRef(ticket.number)} is being handled`, body: `${name} is now looking into "${ticket.subject}".`, link: `/helpdesk/${ticket.id}` });
    }
    await audit(s, "UPDATE", "Ticket", ticket.id, `Ticket ${ticketRef(ticket.number)} assigned to ${name}`);
    refresh(ticket.id);
    return assigneeId ? `Assigned to ${name}` : "Assignee removed";
  });
}

export async function setTicketPriority(id: string, next: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const ticket = await db.ticket.findFirst({ where: { id, companyId: s.companyId } });
    if (!ticket) throw new UserError("Ticket not found.");
    const priority = oneOf(next, TICKET_PRIORITIES, "priority");
    if (priority === ticket.priority) throw new UserError(`Priority is already ${PRIORITY_LABEL[priority].toLowerCase()}.`);
    await db.$transaction([
      db.ticket.update({ where: { id: ticket.id }, data: { priority } }),
      db.ticketComment.create({ data: { ticketId: ticket.id, byName: s.name, byUserId: s.userId, body: `Changed priority to ${PRIORITY_LABEL[priority]}.` } }),
    ]);
    await notifyOthers(s, ticket, { title: `Ticket ${ticketRef(ticket.number)} priority is now ${PRIORITY_LABEL[priority].toLowerCase()}`, body: ticket.subject });
    await audit(s, "UPDATE", "Ticket", ticket.id, `Ticket ${ticketRef(ticket.number)} priority ${ticket.priority} → ${priority}`);
    refresh(ticket.id);
    return `Priority set to ${PRIORITY_LABEL[priority].toLowerCase()}`;
  });
}
