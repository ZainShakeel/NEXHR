import type { AutomationJob } from "..";
import { db } from "../../db";
import { dayOf, zonedTime } from "../../dates";
import { notifyUsers } from "../../notify";
import { ACTIVE_STATUSES, ensureBalancesWithCarry, getLeaveContext, leaveYearLabel, monthlyAllocation } from "../../leave/balances";

const REMINDER_LINK = "/leave?tab=team";
const REMINDER_PREFIX = "Reminder: ";

/**
 * New leave year: give everyone their balances, carrying forward what the policy allows.
 * Only employees who are missing rows for the current leave year are touched, so it is safe to run daily.
 */
const yearRollover: AutomationJob = {
  id: "leave.yearRollover",
  name: "Leave year rollover",
  description: "Creates leave balances for the current leave year and carries forward unused days (up to each type's limit).",
  schedule: "Daily after 1:00 AM",
  everyMinutes: 1440,
  notBeforeHour: 1,
  async run(company) {
    const { year, startMonth } = await getLeaveContext(company.id, company.timezone);
    const [types, employees] = await Promise.all([
      db.leaveType.findMany({ where: { companyId: company.id, isActive: true }, select: { id: true, applicableGender: true } }),
      db.employee.findMany({ where: { companyId: company.id, status: { in: ACTIVE_STATUSES } }, select: { id: true, gender: true } }),
    ]);
    if (!types.length || !employees.length) return;
    const existing = await db.leaveBalance.findMany({
      where: { year, employeeId: { in: employees.map((e) => e.id) } }, select: { employeeId: true, leaveTypeId: true },
    });
    const have = new Set(existing.map((b) => `${b.employeeId}|${b.leaveTypeId}`));
    let created = 0, people = 0;
    for (const e of employees) {
      const gender = e.gender?.toUpperCase();
      const missing = types.some((t) => (t.applicableGender === "ALL" || !gender || t.applicableGender === gender) && !have.has(`${e.id}|${t.id}`));
      if (!missing) continue;
      const n = await ensureBalancesWithCarry(company.id, e.id, year, company.timezone);
      if (n > 0) { created += n; people++; }
    }
    if (created) return `${created} balance${created === 1 ? "" : "s"} created for ${people} employee${people === 1 ? "" : "s"} (leave year ${leaveYearLabel(year, startMonth)})`;
  },
};

/**
 * MONTHLY-accrual types: allocated = daysPerYear / 12 x months elapsed in the leave year (from the later of
 * the year start and the joining month, including the current month), rounded to 0.5.
 * The value is recomputed from scratch each time, so re-running never double counts.
 */
const monthlyAccrual: AutomationJob = {
  id: "leave.monthlyAccrual",
  name: "Monthly leave accrual",
  description: "Tops up balances of leave types that accrue monthly (1/12 of the yearly quota per month).",
  schedule: "Daily",
  everyMinutes: 1440,
  async run(company) {
    const { year, startMonth, today } = await getLeaveContext(company.id, company.timezone);
    const rows = await db.leaveBalance.findMany({
      where: { year, leaveType: { companyId: company.id, isActive: true, accrual: "MONTHLY" }, employee: { companyId: company.id, status: { in: ACTIVE_STATUSES } } },
      select: { id: true, allocated: true, leaveType: { select: { daysPerYear: true } }, employee: { select: { joinDate: true } } },
    });
    let updated = 0;
    for (const b of rows) {
      const allocated = monthlyAllocation(b.leaveType.daysPerYear, b.employee.joinDate, year, startMonth, today);
      if (allocated === b.allocated) continue;
      await db.leaveBalance.update({ where: { id: b.id }, data: { allocated } });
      updated++;
    }
    if (updated) return `${updated} monthly balance${updated === 1 ? "" : "s"} accrued`;
  },
};

/** Nudges the manager and HR about requests that have been waiting for more than two days (at most once a day each). */
const pendingReminder: AutomationJob = {
  id: "leave.pendingReminder",
  name: "Pending leave reminder",
  description: "Reminds approvers about leave requests that have been pending for more than 2 days.",
  schedule: "Daily after 9:00 AM",
  everyMinutes: 1440,
  notBeforeHour: 9,
  async run(company) {
    const cutoff = new Date(Date.now() - 2 * 86_400_000);
    const stale = await db.leaveRequest.findMany({
      where: { companyId: company.id, status: "PENDING", createdAt: { lt: cutoff } },
      select: { employee: { select: { userId: true, manager: { select: { userId: true, status: true } } } } },
    });
    if (!stale.length) return;
    const admins = await db.user.findMany({ where: { companyId: company.id, isActive: true, role: { in: ["OWNER", "HR_ADMIN"] } }, select: { id: true } });

    // user id -> number of stale requests they can act on (never their own)
    const counts = new Map<string, number>();
    const add = (userId: string | null | undefined, requesterUserId: string | null) => {
      if (userId && userId !== requesterUserId) counts.set(userId, (counts.get(userId) ?? 0) + 1);
    };
    for (const r of stale) {
      const targets = new Set(admins.map((a) => a.id));
      const mgr = r.employee.manager;
      if (mgr?.userId && ACTIVE_STATUSES.includes(mgr.status)) targets.add(mgr.userId);
      for (const id of targets) add(id, r.employee.userId);
    }
    if (!counts.size) return;

    const startOfToday = zonedTime(dayOf(new Date(), company.timezone), "00:00", company.timezone);
    const already = await db.notification.findMany({
      where: { userId: { in: [...counts.keys()] }, link: REMINDER_LINK, title: { startsWith: REMINDER_PREFIX }, createdAt: { gte: startOfToday } },
      select: { userId: true },
    });
    const done = new Set(already.map((n) => n.userId));
    let sent = 0;
    for (const [userId, n] of counts) {
      if (done.has(userId)) continue;
      await notifyUsers([userId], {
        title: `${REMINDER_PREFIX}${n} leave request${n === 1 ? " is" : "s are"} waiting for approval`,
        body: "Pending for more than 2 days. Please approve or reject so your colleagues can plan.",
        link: REMINDER_LINK, type: "ACTION",
      });
      sent++;
    }
    if (sent) return `${sent} approver${sent === 1 ? "" : "s"} reminded about ${stale.length} pending request${stale.length === 1 ? "" : "s"}`;
  },
};

/** Automation jobs owned by the leave module. */
export const leaveJobs: AutomationJob[] = [yearRollover, monthlyAccrual, pendingReminder];
