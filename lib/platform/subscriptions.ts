/** Shared filter parsing for the subscriptions list and its CSV export. */
import type { Prisma, SubscriptionStatus } from "@prisma/client";
import { addDays, parseDate } from "@/lib/dates";
import { SUBSCRIPTION_STATUSES } from "@/lib/platform";

export interface SubscriptionFilters { status?: SubscriptionStatus; planId?: string; from: string; to: string; type: "all" | "paid" | "trial" }

export function subscriptionFilters(sp: Record<string, string | undefined>): { filters: SubscriptionFilters; where: Prisma.SubscriptionWhereInput } {
  const status = SUBSCRIPTION_STATUSES.includes(sp.status as SubscriptionStatus) ? (sp.status as SubscriptionStatus) : undefined;
  const planId = sp.plan || undefined;
  const from = parseDate(sp.from);
  const to = parseDate(sp.to);
  const type = sp.type === "paid" || sp.type === "trial" ? sp.type : "all";
  const where: Prisma.SubscriptionWhereInput = {
    ...(status ? { status } : {}),
    ...(planId ? { planId } : {}),
    ...(type === "paid" ? { cycle: { not: "TRIAL" } } : type === "trial" ? { cycle: "TRIAL" } : {}),
    ...(from || to ? { startDate: { ...(from ? { gte: from } : {}), ...(to ? { lt: addDays(to, 1) } : {}) } } : {}),
  };
  return { filters: { status, planId, from: from ? sp.from! : "", to: to ? sp.to! : "", type }, where };
}
