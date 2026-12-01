import type { AutomationJob } from "..";
import { db } from "../../db";
import { UserError } from "../../action";
import { addMonths, dateOnly, daysInMonth, diffDays, fmtDate, monthName, today } from "../../dates";
import { money } from "../../format";
import { audit, notifyAdmins } from "../../notify";
import { generatePayroll } from "../../payroll/engine";

/** Generates the month's draft payroll on the configured day so admins only have to review it. */
const autoDraft: AutomationJob = {
  id: "payroll.autoDraft",
  name: "Automatic draft payroll",
  description: "Creates the draft payroll for the current month on the configured day and asks the admins to review it.",
  schedule: "Daily after 6:00 AM, from the automatic draft day",
  everyMinutes: 1440,
  notBeforeHour: 6,
  async run(company) {
    const settings = await db.companySettings.findUnique({ where: { companyId: company.id } });
    if (!settings?.autoPayrollDraft) return;
    const now = today(company.timezone);
    const year = now.getUTCFullYear(), month = now.getUTCMonth() + 1;
    const dueDay = Math.min(Math.max(1, settings.autoPayrollDay), daysInMonth(year, month));
    if (now.getUTCDate() < dueDay) return;
    const existing = await db.payrollRun.findUnique({ where: { companyId_month_year: { companyId: company.id, month, year } }, select: { id: true } });
    if (existing) return;

    const label = `${monthName(month)} ${year}`;
    try {
      const run = await generatePayroll(company.id, year, month, "Automation");
      const full = await db.company.findUnique({ where: { id: company.id }, select: { currency: true } });
      await notifyAdmins(company.id, {
        title: `Draft payroll for ${label} is ready for review`,
        body: `${run.employeeCount} employees, net pay ${money(run.totalNet, full?.currency)}.${run.note ? " There are warnings to review." : ""}`,
        link: `/payroll/runs/${run.id}`, type: "ACTION",
      });
      await audit(null, "CREATE", "PayrollRun", run.id, `Automatic draft payroll generated for ${label} (${run.employeeCount} employees)`, company.id);
      return `Draft payroll for ${label}: ${run.employeeCount} employees`;
    } catch (e) {
      if (e instanceof UserError) return `Skipped ${label}: ${e.message}`;
      throw e;
    }
  },
};

/** Two days before pay day, nudges the admins when the payroll due on that day is missing or not yet paid. */
const payDayReminder: AutomationJob = {
  id: "payroll.payDayReminder",
  name: "Pay day reminder",
  description: "Two days before pay day, reminds the admins if the payroll that is due has not been run, approved or paid.",
  schedule: "Daily after 9:00 AM, two days before pay day",
  everyMinutes: 1440,
  notBeforeHour: 9,
  async run(company) {
    const settings = await db.companySettings.findUnique({ where: { companyId: company.id } });
    if (!settings) return;
    const now = today(company.timezone);
    const payDateIn = (y: number, m: number) => dateOnly(y, m, Math.min(Math.max(1, settings.payDay), daysInMonth(y, m)));
    let payDate = payDateIn(now.getUTCFullYear(), now.getUTCMonth() + 1);
    if (payDate < now) { const next = addMonths(dateOnly(now.getUTCFullYear(), now.getUTCMonth() + 1, 1), 1); payDate = payDateIn(next.getUTCFullYear(), next.getUTCMonth() + 1); }
    if (diffDays(payDate, now) !== 2) return;

    // A pay day early in the month pays the previous month's salaries; a late pay day pays the month it falls in.
    const period = settings.payDay >= 20 ? payDate : addMonths(dateOnly(payDate.getUTCFullYear(), payDate.getUTCMonth() + 1, 1), -1);
    const year = period.getUTCFullYear(), month = period.getUTCMonth() + 1;
    const label = `${monthName(month)} ${year}`;
    const employees = await db.employee.count({ where: { companyId: company.id, status: { in: ["PROBATION", "ACTIVE", "NOTICE_PERIOD"] } } });
    if (employees === 0) return;
    const run = await db.payrollRun.findUnique({ where: { companyId_month_year: { companyId: company.id, month, year } }, select: { id: true, status: true } });
    if (run?.status === "PAID") return;

    const title = `Pay day is ${fmtDate(payDate)}: payroll for ${label} is ${!run ? "not run yet" : run.status === "DRAFT" ? "still a draft" : "approved but not paid"}`;
    // Once only: skip when this reminder was already sent (e.g. the job was also run manually).
    const already = await db.notification.findFirst({ where: { title, user: { companyId: company.id }, createdAt: { gte: new Date(Date.now() - 5 * 86_400_000) } }, select: { id: true } });
    if (already) return;
    await notifyAdmins(company.id, {
      title,
      body: !run ? "Run payroll now so salaries can be paid on time." : run.status === "DRAFT" ? "Review and approve the draft so salaries can be paid on time." : "Mark the payroll as paid once the salaries have been transferred.",
      link: run ? `/payroll/runs/${run.id}` : "/payroll?tab=runs", type: "WARNING",
    });
    return `Reminder sent for ${label} (${run ? run.status.toLowerCase() : "not run"})`;
  },
};

/** Automation jobs owned by the payroll module. */
export const payrollJobs: AutomationJob[] = [autoDraft, payDayReminder];
