"use server";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { act, bool, numOf, optStr, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { requirePlatform } from "@/lib/session";
import { provisionCompany } from "@/lib/company-setup";
import { addDays, dayOf, fmtDate, parseDate } from "@/lib/dates";
import { money, round2 } from "@/lib/format";
import { appUrl, notifyAdmins, sendMail } from "@/lib/notify";
import { runJob } from "@/lib/automation";
import { JOBS } from "@/lib/automation/jobs";
import { PLATFORM_TZ, platformAudit, tempPassword } from "@/lib/platform";
import { periodEnd } from "@/lib/platform/billing";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function companyOrThrow(id: string) {
  const company = await db.company.findUnique({ where: { id }, include: { plan: true } });
  if (!company) throw new UserError("This company no longer exists.");
  return company;
}
async function ownerOf(companyId: string) {
  return db.user.findFirst({ where: { companyId, role: "OWNER" }, orderBy: { createdAt: "asc" } });
}
function refresh(companyId?: string) {
  revalidatePath("/platform", "layout");
  if (companyId) revalidatePath(`/platform/companies/${companyId}`);
}

// ───────────────────────────── Companies ─────────────────────────────

export async function createCompany(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requirePlatform();
    const name = reqStr(fd, "name", "Company name");
    const ownerName = reqStr(fd, "ownerName", "Owner name");
    const ownerEmail = reqStr(fd, "ownerEmail", "Owner e-mail").toLowerCase();
    if (!EMAIL_RE.test(ownerEmail)) throw new UserError("Enter a valid owner e-mail address.");
    const password = reqStr(fd, "ownerPassword", "Password");
    if (password.length < 8) throw new UserError("The password must be at least 8 characters.");
    const trialDays = Math.round(numOf(fd, "trialDays", 14));
    if (trialDays < 0 || trialDays > 365) throw new UserError("Trial days must be between 0 and 365.");
    const status = str(fd, "status") === "ACTIVE" ? "ACTIVE" : "TRIAL";
    const planCode = str(fd, "planCode") || undefined;
    if (planCode && !(await db.plan.findUnique({ where: { code: planCode } }))) throw new UserError("The selected plan no longer exists.");

    const { company, owner } = await provisionCompany({ name, ownerName, ownerEmail, ownerPassword: password, planCode, trialDays, status, city: optStr(fd, "city"), phone: optStr(fd, "phone") });
    // The password was chosen by the platform team, so the owner must replace it on first sign-in.
    await db.user.update({ where: { id: owner.id }, data: { mustChangePassword: true } });
    await sendMail({ to: owner.email, companyId: company.id, subject: "Your NexHR workspace is ready", text: `Hi ${owner.name},\n\nA NexHR workspace has been created for "${company.name}". Sign in at ${appUrl("/login")} with this e-mail address and the temporary password shared with you by our team. You will be asked to choose a new password.\n\nNexHR` });
    await platformAudit(s, "CREATE", "Company", company.id, `Company ${company.name} created from the platform console (${status}, ${trialDays}-day trial)`, company.id);
    refresh();
    return { message: `${company.name} created`, data: { id: company.id } };
  });
}

export async function changePlan(companyId: string, _: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requirePlatform();
    const company = await companyOrThrow(companyId);
    const plan = await db.plan.findUnique({ where: { id: reqStr(fd, "planId", "Plan") } });
    if (!plan) throw new UserError("The selected plan no longer exists.");
    if (plan.id === company.planId) throw new UserError(`${company.name} is already on the ${plan.name} plan.`);
    await db.company.update({ where: { id: company.id }, data: { planId: plan.id } });
    await notifyAdmins(company.id, { title: `Your plan is now ${plan.name}`, body: `Up to ${plan.maxEmployees} employees.`, link: "/settings/billing", type: "INFO" });
    await platformAudit(s, "PLAN_CHANGE", "Company", company.id, `Plan changed from ${company.plan?.name ?? "none"} to ${plan.name}`, company.id);
    refresh(company.id);
    return `Plan changed to ${plan.name}`;
  });
}

export async function setCompanyStatus(companyId: string, target: "ACTIVE" | "SUSPENDED" | "CANCELLED"): Promise<ActionResult> {
  return act(async () => {
    const s = await requirePlatform();
    if (!["ACTIVE", "SUSPENDED", "CANCELLED"].includes(target)) throw new UserError("Unknown status.");
    const company = await companyOrThrow(companyId);
    let next: "ACTIVE" | "TRIAL" | "SUSPENDED" | "CANCELLED" = target;
    if (target === "ACTIVE") {
      // Re-activating a workspace that never paid and is still inside its trial puts it back on trial.
      const paid = await db.subscription.count({ where: { companyId, cycle: { not: "TRIAL" }, amount: { gt: 0 } } });
      if (!paid && company.status !== "TRIAL" && company.trialEndsAt && company.trialEndsAt > new Date()) next = "TRIAL";
    }
    if (next === company.status) throw new UserError(`${company.name} is already ${next.toLowerCase()}.`);
    await db.company.update({ where: { id: companyId }, data: { status: next } });
    if (target === "CANCELLED") await db.subscription.updateMany({ where: { companyId, status: "ACTIVE" }, data: { status: "CANCELLED" } });

    const owner = await ownerOf(companyId);
    if (owner) {
      const text =
        next === "SUSPENDED" ? `The NexHR workspace for "${company.name}" has been suspended. Sign-in is disabled until it is re-activated. Your data is kept. Please contact our team to restore access.`
        : next === "CANCELLED" ? `The NexHR workspace for "${company.name}" has been cancelled. Sign-in is disabled. Please contact our team if you would like to come back.`
        : `The NexHR workspace for "${company.name}" is active again. You can sign in at ${appUrl("/login")}.`;
      await sendMail({ to: owner.email, companyId, subject: `NexHR workspace ${next === "SUSPENDED" ? "suspended" : next === "CANCELLED" ? "cancelled" : "re-activated"}`, text: `Hi ${owner.name},\n\n${text}\n\nNexHR` });
    }
    const action = next === "SUSPENDED" ? "SUSPEND" : next === "CANCELLED" ? "CANCEL" : company.status === "TRIAL" ? "ACTIVATE" : "REACTIVATE";
    await platformAudit(s, action, "Company", companyId, `Status changed from ${company.status} to ${next}`, companyId);
    refresh(companyId);
    return `${company.name} is now ${next.toLowerCase()}`;
  });
}

export async function extendTrial(companyId: string, _: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requirePlatform();
    const company = await companyOrThrow(companyId);
    if (company.status !== "TRIAL") throw new UserError("Only a company on trial can have its trial extended. Re-activate it first if it is suspended.");
    const days = Math.round(numOf(fd, "days", 0));
    if (days < 1 || days > 365) throw new UserError("Enter a number of days between 1 and 365.");
    const now = new Date();
    const from = company.trialEndsAt && company.trialEndsAt > now ? company.trialEndsAt : now;
    const trialEndsAt = addDays(from, days);
    await db.company.update({ where: { id: companyId }, data: { trialEndsAt } });
    const trialSub = await db.subscription.findFirst({ where: { companyId, cycle: "TRIAL" }, orderBy: { createdAt: "desc" } });
    if (trialSub) await db.subscription.update({ where: { id: trialSub.id }, data: { endDate: trialEndsAt, status: "ACTIVE" } });
    const until = fmtDate(dayOf(trialEndsAt, company.timezone));
    await notifyAdmins(companyId, { title: "Your free trial has been extended", body: `It now runs until ${until}.`, link: "/settings/billing", type: "SUCCESS" });
    await platformAudit(s, "TRIAL_EXTEND", "Company", companyId, `Trial extended by ${days} day${days === 1 ? "" : "s"} to ${until}`, companyId);
    refresh(companyId);
    return `Trial extended to ${until}`;
  });
}

export async function recordPayment(companyId: string, _: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requirePlatform();
    const company = await companyOrThrow(companyId);
    if (company.status === "CANCELLED") throw new UserError("This company is cancelled. Re-activate it before recording a payment.");
    const plan = await db.plan.findUnique({ where: { id: reqStr(fd, "planId", "Plan") } });
    if (!plan) throw new UserError("The selected plan no longer exists.");
    const cycle = str(fd, "cycle") === "YEARLY" ? "YEARLY" : "MONTHLY";
    const amount = round2(numOf(fd, "amount", NaN));
    if (!Number.isFinite(amount) || amount <= 0) throw new UserError("Enter the amount received (greater than zero).");
    const startDate = parseDate(str(fd, "startDate"));
    if (!startDate) throw new UserError("Choose the start date of the paid period.");
    const endDate = periodEnd(startDate, cycle);
    if (endDate <= new Date()) throw new UserError("That period has already ended. Choose a start date whose period is still running.");

    // Whatever was running on the start date is replaced: trials always, paid periods only when the plan changes (a renewal keeps both).
    const overlapping = await db.subscription.findMany({ where: { companyId, status: "ACTIVE", startDate: { lte: startDate }, endDate: { gt: startDate } } });
    const superseded = overlapping.filter((o) => o.cycle === "TRIAL" || o.planId !== plan.id).map((o) => o.id);
    await db.$transaction([
      db.subscription.updateMany({ where: { id: { in: superseded } }, data: { status: "EXPIRED" } }),
      db.subscription.updateMany({ where: { companyId, status: "ACTIVE", cycle: "TRIAL" }, data: { status: "EXPIRED" } }),
      db.subscription.create({ data: { companyId, planId: plan.id, amount, currency: plan.currency, cycle, startDate, endDate, status: "ACTIVE", reference: optStr(fd, "reference"), notes: optStr(fd, "notes") } }),
      db.company.update({ where: { id: companyId }, data: { status: "ACTIVE", planId: plan.id } }),
    ]);

    const period = `${fmtDate(startDate)} to ${fmtDate(endDate)}`;
    await notifyAdmins(companyId, { title: `Payment received: ${plan.name} plan is active`, body: `${money(amount, plan.currency)} for ${period}.`, link: "/settings/billing", type: "SUCCESS" });
    const owner = await ownerOf(companyId);
    if (owner) await sendMail({ to: owner.email, companyId, subject: "NexHR payment received", text: `Hi ${owner.name},\n\nWe have recorded a payment of ${money(amount, plan.currency)} for "${company.name}".\n\nPlan: ${plan.name} (${cycle === "YEARLY" ? "yearly" : "monthly"})\nPeriod: ${period}${str(fd, "reference") ? `\nReference: ${str(fd, "reference")}` : ""}\n\nThank you for choosing NexHR.` });
    await platformAudit(s, "PAYMENT", "Subscription", null, `Payment of ${money(amount, plan.currency)} recorded: ${plan.name} ${cycle.toLowerCase()}, ${period}`, companyId);
    refresh(companyId);
    return `Payment recorded. ${company.name} is active on ${plan.name} until ${fmtDate(endDate)}`;
  });
}

export async function cancelSubscription(subscriptionId: string): Promise<ActionResult> {
  return act(async () => {
    const s = await requirePlatform();
    const sub = await db.subscription.findUnique({ where: { id: subscriptionId }, include: { plan: { select: { name: true } } } });
    if (!sub) throw new UserError("This subscription no longer exists.");
    if (sub.status !== "ACTIVE" && sub.status !== "PENDING") throw new UserError("Only an active or pending subscription can be cancelled.");
    await db.subscription.update({ where: { id: sub.id }, data: { status: "CANCELLED" } });
    await platformAudit(s, "SUBSCRIPTION_CANCEL", "Subscription", sub.id, `${sub.plan.name} subscription (${fmtDate(dayOf(sub.startDate, PLATFORM_TZ))} to ${fmtDate(dayOf(sub.endDate, PLATFORM_TZ))}) cancelled`, sub.companyId);
    refresh(sub.companyId);
    return "Subscription cancelled";
  });
}

/** Sets a temporary password for the company owner. The password is returned once in `data.password` and never stored in clear. */
export async function resetOwnerPassword(companyId: string): Promise<ActionResult> {
  return act(async () => {
    const s = await requirePlatform();
    const company = await companyOrThrow(companyId);
    const owner = await ownerOf(companyId);
    if (!owner) throw new UserError("This company has no owner account.");
    const password = tempPassword();
    await db.user.update({ where: { id: owner.id }, data: { passwordHash: await bcrypt.hash(password, 10), mustChangePassword: true, isActive: true, resetToken: null, resetExpiresAt: null } });
    await sendMail({ to: owner.email, companyId, subject: "Your NexHR password was reset", text: `Hi ${owner.name},\n\nThe NexHR team has reset the password of your account for "${company.name}". Use the temporary password shared with you to sign in at ${appUrl("/login")}; you will be asked to choose a new one.\n\nIf you did not ask for this, please contact us.` });
    await platformAudit(s, "PASSWORD_RESET", "User", owner.id, `Owner password reset for ${owner.email}`, companyId);
    return { message: "Temporary password created", data: { password, email: owner.email } };
  });
}

export async function deleteCompany(companyId: string, _: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requirePlatform();
    const company = await companyOrThrow(companyId);
    if (str(fd, "confirm") !== company.name) throw new UserError("The name you typed does not match. Type the company name exactly to confirm.");
    // Rows that reference tenant lookups with a restricting foreign key go first; everything else cascades from the company.
    await db.$transaction([
      db.salaryStructureLine.deleteMany({ where: { structure: { employee: { companyId } } } }),
      db.leaveRequest.deleteMany({ where: { companyId } }),
      db.expenseClaim.deleteMany({ where: { companyId } }),
      db.emailLog.deleteMany({ where: { companyId } }),
      db.company.delete({ where: { id: companyId } }),
    ]);
    await platformAudit(s, "DELETE", "Company", companyId, `Company ${company.name} (${company.slug}) and all of its data deleted`, null);
    revalidatePath("/platform", "layout");
    redirect("/platform/companies?deleted=1");
  });
}

// ───────────────────────────── Plans ─────────────────────────────

export async function savePlan(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requirePlatform();
    const id = str(fd, "id");
    const code = reqStr(fd, "code", "Code").replace(/[^A-Za-z0-9_-]/g, "");
    if (!code) throw new UserError("The code may contain letters, digits, dashes and underscores only.");
    const name = reqStr(fd, "name", "Name");
    const priceMonthly = round2(numOf(fd, "priceMonthly", 0));
    const priceYearly = round2(numOf(fd, "priceYearly", 0));
    if (priceMonthly < 0 || priceYearly < 0) throw new UserError("Prices cannot be negative.");
    const maxEmployees = Math.round(numOf(fd, "maxEmployees", 10));
    if (maxEmployees < 1) throw new UserError("The employee limit must be at least 1.");
    const currency = (str(fd, "currency") || "PKR").toUpperCase().slice(0, 5);
    const features = str(fd, "features").split(/\r?\n/).map((f) => f.trim()).filter(Boolean);
    const data = { code, name, description: optStr(fd, "description"), priceMonthly, priceYearly, currency, maxEmployees, features, isActive: bool(fd, "isActive"), sortOrder: Math.round(numOf(fd, "sortOrder", 0)) };

    const clash = await db.plan.findUnique({ where: { code } });
    if (clash && clash.id !== id) throw new UserError(`Another plan already uses the code ${code}.`);
    if (id) {
      if (!(await db.plan.findUnique({ where: { id } }))) throw new UserError("This plan no longer exists.");
      await db.plan.update({ where: { id }, data });
    } else await db.plan.create({ data });
    await platformAudit(s, id ? "UPDATE" : "CREATE", "Plan", id || null, `Plan ${name} (${code}) ${id ? "updated" : "created"}`);
    refresh();
    revalidatePath("/pricing");
    revalidatePath("/");
    return id ? "Plan updated" : "Plan created";
  });
}

export async function deletePlan(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await requirePlatform();
    const plan = await db.plan.findUnique({ where: { id }, include: { _count: { select: { companies: true, subscriptions: true } } } });
    if (!plan) throw new UserError("This plan no longer exists.");
    if (plan._count.companies > 0) throw new UserError(`${plan._count.companies} compan${plan._count.companies === 1 ? "y is" : "ies are"} on this plan. Move them to another plan first, or mark the plan inactive.`);
    if (plan._count.subscriptions > 0) throw new UserError("This plan appears in the subscription history, so it cannot be deleted. Mark it inactive instead.");
    await db.plan.delete({ where: { id } });
    await platformAudit(s, "DELETE", "Plan", id, `Plan ${plan.name} (${plan.code}) deleted`);
    refresh();
    revalidatePath("/pricing");
    revalidatePath("/");
    return "Plan deleted";
  });
}

// ───────────────────────────── System ─────────────────────────────

export async function addSuperAdmin(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requirePlatform();
    const name = reqStr(fd, "name", "Name");
    const email = reqStr(fd, "email", "E-mail").toLowerCase();
    if (!EMAIL_RE.test(email)) throw new UserError("Enter a valid e-mail address.");
    const password = reqStr(fd, "password", "Password");
    if (password.length < 8) throw new UserError("The password must be at least 8 characters.");
    if (await db.user.findUnique({ where: { email } })) throw new UserError("An account with this e-mail already exists.");
    const user = await db.user.create({ data: { name, email, passwordHash: await bcrypt.hash(password, 10), role: "SUPER_ADMIN", companyId: null } });
    await platformAudit(s, "CREATE", "User", user.id, `Super admin ${email} added`);
    refresh();
    return "Super admin added";
  });
}

export async function setSuperAdminActive(userId: string, active: boolean): Promise<ActionResult> {
  return act(async () => {
    const s = await requirePlatform();
    if (userId === s.userId) throw new UserError("You cannot deactivate your own account.");
    const user = await db.user.findFirst({ where: { id: userId, role: "SUPER_ADMIN" } });
    if (!user) throw new UserError("This super admin no longer exists.");
    await db.user.update({ where: { id: user.id }, data: { isActive: active === true } });
    await platformAudit(s, "UPDATE", "User", user.id, `Super admin ${user.email} ${active ? "re-activated" : "deactivated"}`);
    refresh();
    return active ? "Account re-activated" : "Account deactivated";
  });
}

export async function changeOwnPassword(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requirePlatform();
    const next = reqStr(fd, "password", "New password");
    if (next.length < 8) throw new UserError("The new password must be at least 8 characters.");
    if (next !== str(fd, "confirm")) throw new UserError("The two passwords do not match.");
    const user = await db.user.findUniqueOrThrow({ where: { id: s.userId } });
    if (!(await bcrypt.compare(str(fd, "current"), user.passwordHash))) throw new UserError("Your current password is incorrect.");
    await db.user.update({ where: { id: s.userId }, data: { passwordHash: await bcrypt.hash(next, 10), mustChangePassword: false } });
    await platformAudit(s, "PASSWORD_CHANGE", "User", s.userId, "Super admin changed their own password");
    return "Password updated";
  });
}

/** Runs one automation job now for every active / trial company. */
export async function runAutomationJob(jobId: string): Promise<ActionResult> {
  return act(async () => {
    const s = await requirePlatform();
    const job = JOBS.find((j) => j.id === jobId);
    if (!job) throw new UserError("Unknown automation job.");
    const r = await runJob(job, "MANUAL");
    await platformAudit(s, "RUN_JOB", "AutomationRun", null, `Ran ${job.name} for all companies: ${r.status}`);
    refresh();
    if (r.status !== "SUCCESS") throw new UserError(`${job.name} finished with errors. See the run history for details.`);
    return `${job.name} finished: ${r.summary.slice(0, 120)}`;
  });
}
