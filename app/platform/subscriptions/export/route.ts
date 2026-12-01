import { db } from "@/lib/db";
import { getPlatformSession } from "@/lib/session";
import { dayOf, today, ymd } from "@/lib/dates";
import { csvResponse, toCsv } from "@/lib/format";
import { PLATFORM_TZ } from "@/lib/platform";
import { subscriptionFilters } from "@/lib/platform/subscriptions";

/** CSV of all subscriptions matching the current filters (super admins only). */
export async function GET(req: Request) {
  const s = await getPlatformSession();
  if (!s) return new Response("Not authorised", { status: 401 });
  const sp = Object.fromEntries(new URL(req.url).searchParams) as Record<string, string | undefined>;
  const { where } = subscriptionFilters(sp);
  const rows = await db.subscription.findMany({
    where, orderBy: { startDate: "desc" }, take: 20_000,
    include: { plan: { select: { name: true, code: true } }, company: { select: { name: true, slug: true, status: true } } },
  });
  const csv = toCsv(
    ["Company", "Slug", "Company status", "Plan", "Plan code", "Cycle", "Amount", "Currency", "Start date", "End date", "Status", "Reference", "Notes", "Recorded on"],
    rows.map((r) => [
      r.company.name, r.company.slug, r.company.status, r.plan.name, r.plan.code, r.cycle, r.amount, r.currency,
      ymd(dayOf(r.startDate, PLATFORM_TZ)), ymd(dayOf(r.endDate, PLATFORM_TZ)), r.status, r.reference, r.notes, ymd(dayOf(r.createdAt, PLATFORM_TZ)),
    ]),
  );
  return csvResponse(`nexhr-subscriptions-${ymd(today(PLATFORM_TZ))}.csv`, csv);
}
