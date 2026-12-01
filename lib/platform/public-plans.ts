/** Plans shown on the public marketing site. Never throws: an unreachable database simply yields no plans. */
import { db } from "@/lib/db";

export interface PublicPlan { code: string; name: string; description: string | null; priceMonthly: number; priceYearly: number; currency: string; maxEmployees: number; features: string[] }

export async function getPublicPlans(): Promise<PublicPlan[]> {
  try {
    return await db.plan.findMany({
      where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { priceMonthly: "asc" }],
      select: { code: true, name: true, description: true, priceMonthly: true, priceYearly: true, currency: true, maxEmployees: true, features: true },
    });
  } catch (e) {
    console.error("[marketing] could not load plans", e);
    return [];
  }
}
