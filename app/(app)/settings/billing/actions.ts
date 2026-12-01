"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { act, UserError, type ActionResult } from "@/lib/action";
import { assertAdmin } from "@/lib/permissions";
import { audit, sendMail } from "@/lib/notify";
import { money } from "@/lib/format";

/** Records a plan-change request. The platform console reads PLAN_REQUEST audit entries and activates the plan. */
export async function requestPlan(planId: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const [plan, company, owners] = await Promise.all([
      db.plan.findFirst({ where: { id: planId, isActive: true } }),
      db.company.findUniqueOrThrow({ where: { id: s.companyId }, select: { name: true, planId: true } }),
      db.user.findMany({ where: { companyId: s.companyId, role: "OWNER", isActive: true }, select: { email: true, name: true } }),
    ]);
    if (!plan) throw new UserError("This plan is no longer available.");
    if (plan.id === company.planId) throw new UserError("Your company is already on this plan.");
    const since = new Date(Date.now() - 86_400_000);
    if (await db.auditLog.count({ where: { companyId: s.companyId, action: "PLAN_REQUEST", entityId: plan.id, createdAt: { gte: since } } })) throw new UserError("This plan was already requested in the last 24 hours. Our team will be in touch shortly.");
    await audit(s, "PLAN_REQUEST", "Plan", plan.id, `${company.name} requested the ${plan.name} plan (${money(plan.priceMonthly, plan.currency)} per month, up to ${plan.maxEmployees} employees)`);
    for (const o of owners) {
      await sendMail({
        to: o.email, companyId: s.companyId, subject: `We received your request for the ${plan.name} plan`,
        text: `Hi ${o.name},\n\n${s.name} requested a change of ${company.name} to the ${plan.name} plan (${money(plan.priceMonthly, plan.currency)} per month, up to ${plan.maxEmployees} employees).\n\nOur team will contact you with the payment details and activate the plan once it is confirmed. Nothing changes on your account until then.\n\nThank you for using NexHR.`,
      });
    }
    revalidatePath("/settings/billing");
    return `Request for the ${plan.name} plan sent. We will be in touch shortly.`;
  });
}
