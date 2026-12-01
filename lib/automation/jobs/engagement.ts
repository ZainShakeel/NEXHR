import type { AutomationJob } from "..";
import { db } from "../../db";
import { addDays, diffDays, fmtDate, today, zonedTime } from "../../dates";
import { notifyAdmins, notifyEmployees } from "../../notify";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Automation jobs owned by the engagement module (performance, helpdesk). */
export const engagementJobs: AutomationJob[] = [
  {
    id: "performance.reviewReminders",
    name: "Performance review reminders",
    description: "Reminds employees with a pending self-assessment and reviewers with pending team reviews 3 days before the cycle due date and on the due date.",
    schedule: "Daily at 9:00",
    everyMinutes: 1440,
    notBeforeHour: 9,
    async run(company) {
      const now = today(company.timezone);
      const cycles = await db.reviewCycle.findMany({
        where: { companyId: company.id, status: "ACTIVE", dueDate: { in: [now, addDays(now, 3)] } },
        select: { id: true, name: true, dueDate: true },
      });
      let employees = 0, reviewers = 0;
      for (const cycle of cycles) {
        const left = diffDays(cycle.dueDate, now);
        if (left !== 0 && left !== 3) continue;
        const when = left === 0 ? "today" : `in 3 days (${fmtDate(cycle.dueDate)})`;
        const pending = await db.review.findMany({
          where: { companyId: company.id, cycleId: cycle.id, status: { in: ["PENDING_SELF", "PENDING_MANAGER"] } },
          select: { employeeId: true, reviewerId: true, status: true },
        });
        const selfIds = pending.filter((r) => r.status === "PENDING_SELF").map((r) => r.employeeId);
        const reviewerIds = [...new Set(pending.filter((r) => r.status === "PENDING_MANAGER" && r.reviewerId).map((r) => r.reviewerId as string))];
        const unassigned = pending.filter((r) => r.status === "PENDING_MANAGER" && !r.reviewerId).length;
        await notifyEmployees(selfIds, {
          title: `Your self-assessment is due ${left === 0 ? "today" : "in 3 days"}`, body: `${cycle.name} closes ${when}. Please submit your self-assessment.`,
          link: "/performance?tab=reviews", type: left === 0 ? "WARNING" : "ACTION",
        });
        await notifyEmployees(reviewerIds, {
          title: `Team reviews are due ${left === 0 ? "today" : "in 3 days"}`, body: `${cycle.name} closes ${when}. You still have reviews to complete.`,
          link: "/performance?tab=give", type: left === 0 ? "WARNING" : "ACTION",
        });
        if (unassigned > 0) {
          await notifyAdmins(company.id, {
            title: `${plural(unassigned, "review")} without a reviewer ${unassigned === 1 ? "is" : "are"} due ${left === 0 ? "today" : "in 3 days"}`,
            body: `${cycle.name}: these reviews must be completed by an administrator.`, link: `/performance/cycles/${cycle.id}?status=PENDING_MANAGER`, type: "ACTION",
          });
        }
        employees += selfIds.length;
        reviewers += reviewerIds.length;
      }
      if (employees + reviewers === 0) return;
      return `Reminded ${plural(employees, "employee")} and ${plural(reviewers, "reviewer")}`;
    },
  },
  {
    id: "helpdesk.staleTickets",
    name: "Stale helpdesk tickets",
    description: "Alerts the HR admins once when a ticket has been open and unassigned for 2 days.",
    schedule: "Daily at 9:00",
    everyMinutes: 1440,
    notBeforeHour: 9,
    async run(company) {
      // Day-offset matching: only tickets raised exactly two calendar days ago, so each ticket is reported once.
      const now = today(company.timezone);
      const from = zonedTime(addDays(now, -2), "00:00", company.timezone);
      const to = zonedTime(addDays(now, -1), "00:00", company.timezone);
      const tickets = await db.ticket.findMany({
        where: { companyId: company.id, status: "OPEN", assigneeId: null, createdAt: { gte: from, lt: to } },
        select: { id: true, number: true, subject: true },
        orderBy: { number: "asc" },
      });
      if (tickets.length === 0) return;
      const ref = (n: number) => `#${String(n).padStart(4, "0")}`;
      if (tickets.length === 1) {
        const t = tickets[0];
        await notifyAdmins(company.id, { title: `Ticket ${ref(t.number)} has been waiting for 2 days`, body: `"${t.subject}" is still open and unassigned.`, link: `/helpdesk/${t.id}`, type: "WARNING" });
      } else {
        await notifyAdmins(company.id, {
          title: `${tickets.length} tickets have been waiting for 2 days`, body: `Still open and unassigned: ${tickets.map((t) => ref(t.number)).join(", ")}.`,
          link: "/helpdesk?tab=all&status=OPEN&assignee=none", type: "WARNING",
        });
      }
      return `Flagged ${plural(tickets.length, "stale ticket")}`;
    },
  },
];
