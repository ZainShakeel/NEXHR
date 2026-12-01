import type { AutomationJob } from "..";
import { db } from "../../db";
import { addDays, dayOf, diffDays, fmtDate, today, zonedTime } from "../../dates";
import { appUrl, audit, notifyAdmins, sendMail } from "../../notify";

const BILLING_LINK = "/settings/billing";
const REMIND_DAYS_BEFORE = 3;

/** True when this company already has an audit marker for `action` since `since` (keeps one-off notices from repeating). */
async function alreadyLogged(companyId: string, action: string, since: Date) {
  return (await db.auditLog.count({ where: { companyId, action, createdAt: { gte: since } } })) > 0;
}

async function ownerOf(companyId: string) {
  return db.user.findFirst({ where: { companyId, role: "OWNER", isActive: true }, orderBy: { createdAt: "asc" }, select: { name: true, email: true } });
}

/**
 * Subscription lifecycle for one company:
 *  - ACTIVE subscriptions past their end date become EXPIRED
 *  - a trial that has ended without a paid subscription is announced once to the admins (status is left as TRIAL)
 *  - a reminder goes out exactly 3 days before the trial or the paid subscription ends
 */
const subscriptions: AutomationJob = {
  id: "platform.subscriptions",
  name: "Subscription lifecycle",
  description: "Expires finished subscriptions, announces ended trials and sends renewal reminders 3 days before a trial or subscription ends.",
  schedule: "Daily",
  everyMinutes: 1440,
  async run(c) {
    const now = new Date();
    const notes: string[] = [];
    const company = await db.company.findUnique({ where: { id: c.id }, select: { status: true, trialEndsAt: true, plan: { select: { name: true } } } });
    if (!company) return;

    const hadPaid = await db.subscription.count({ where: { companyId: c.id, status: "ACTIVE", cycle: { not: "TRIAL" }, endDate: { lt: now } } });
    const expired = await db.subscription.updateMany({ where: { companyId: c.id, status: "ACTIVE", endDate: { lt: now } }, data: { status: "EXPIRED" } });
    if (expired.count) notes.push(`${expired.count} subscription${expired.count === 1 ? "" : "s"} expired`);

    const paid = await db.subscription.findFirst({
      where: { companyId: c.id, status: "ACTIVE", cycle: { not: "TRIAL" }, endDate: { gte: now } },
      orderBy: { endDate: "desc" },
      select: { endDate: true, plan: { select: { name: true } } },
    });
    const day = today(c.timezone);
    const dayStart = zonedTime(day, "00:00", c.timezone);
    const owner = await ownerOf(c.id);

    // Paid period lapsed with nothing to replace it
    if (hadPaid > 0 && !paid && company.status === "ACTIVE" && !(await alreadyLogged(c.id, "SUBSCRIPTION_EXPIRED", addDays(now, -1)))) {
      await notifyAdmins(c.id, { title: "Your NexHR subscription has expired", body: "Renew your plan to keep your workspace active.", link: BILLING_LINK, type: "WARNING" });
      if (owner) await sendMail({ to: owner.email, companyId: c.id, subject: "Your NexHR subscription has expired", text: `Hi ${owner.name},\n\nThe subscription for "${c.name}" has expired. Renew it from Settings > Plan & billing to keep your workspace active:\n${appUrl(BILLING_LINK)}\n\nNexHR` });
      await audit(null, "SUBSCRIPTION_EXPIRED", "Company", c.id, `Subscription expired for ${c.name}; admins notified`, c.id);
      notes.push("expiry notice sent");
    }

    if (company.status === "TRIAL" && company.trialEndsAt && !paid) {
      const end = company.trialEndsAt;
      if (end < now) {
        // Trial over: tell the admins once. Suspension stays a manual platform decision.
        if (!(await alreadyLogged(c.id, "TRIAL_ENDED", end))) {
          await notifyAdmins(c.id, { title: "Your free trial has ended", body: "Choose a plan to keep using NexHR without interruption.", link: BILLING_LINK, type: "WARNING" });
          if (owner) await sendMail({ to: owner.email, companyId: c.id, subject: "Your NexHR free trial has ended", text: `Hi ${owner.name},\n\nThe free trial for "${c.name}" ended on ${fmtDate(dayOf(end, c.timezone))}. Your data is safe. Choose a plan from Settings > Plan & billing to keep using NexHR:\n${appUrl(BILLING_LINK)}\n\nNexHR` });
          await audit(null, "TRIAL_ENDED", "Company", c.id, `Trial ended for ${c.name}; admins notified`, c.id);
          notes.push("trial-ended notice sent");
        }
      } else if (diffDays(dayOf(end, c.timezone), day) === REMIND_DAYS_BEFORE && !(await alreadyLogged(c.id, "TRIAL_REMINDER", dayStart))) {
        await notifyAdmins(c.id, { title: `Your free trial ends in ${REMIND_DAYS_BEFORE} days`, body: "Choose a plan now so nothing is interrupted.", link: BILLING_LINK, type: "ACTION" });
        if (owner) await sendMail({ to: owner.email, companyId: c.id, subject: `Your NexHR trial ends in ${REMIND_DAYS_BEFORE} days`, text: `Hi ${owner.name},\n\nThe free trial for "${c.name}" ends on ${fmtDate(dayOf(end, c.timezone))}. Choose a plan from Settings > Plan & billing to continue without interruption:\n${appUrl(BILLING_LINK)}\n\nNexHR` });
        await audit(null, "TRIAL_REMINDER", "Company", c.id, `Trial reminder sent to ${c.name} (ends ${fmtDate(dayOf(end, c.timezone))})`, c.id);
        notes.push("trial reminder sent");
      }
    }

    if (paid && diffDays(dayOf(paid.endDate, c.timezone), day) === REMIND_DAYS_BEFORE && !(await alreadyLogged(c.id, "SUBSCRIPTION_REMINDER", dayStart))) {
      const planName = paid.plan?.name ?? company.plan?.name ?? "NexHR";
      await notifyAdmins(c.id, { title: `Your ${planName} subscription ends in ${REMIND_DAYS_BEFORE} days`, body: "Renew it to keep your workspace active.", link: BILLING_LINK, type: "ACTION" });
      if (owner) await sendMail({ to: owner.email, companyId: c.id, subject: `Your NexHR subscription ends in ${REMIND_DAYS_BEFORE} days`, text: `Hi ${owner.name},\n\nThe ${planName} subscription for "${c.name}" ends on ${fmtDate(dayOf(paid.endDate, c.timezone))}. Renew it from Settings > Plan & billing:\n${appUrl(BILLING_LINK)}\n\nNexHR` });
      await audit(null, "SUBSCRIPTION_REMINDER", "Company", c.id, `Renewal reminder sent to ${c.name} (ends ${fmtDate(dayOf(paid.endDate, c.timezone))})`, c.id);
      notes.push("renewal reminder sent");
    }

    return notes.length ? notes.join(", ") : undefined;
  },
};

/** Automation jobs owned by the platform module. */
export const platformJobs: AutomationJob[] = [subscriptions];
